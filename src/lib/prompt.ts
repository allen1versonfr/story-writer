import { estimateTokens, maxReplyTokens } from "./cost.ts";
import { factsFor } from "./facts.ts";
import { examplesFor, styleText } from "./style.ts";
import type { Character, Fact, MasterPrompt, Part, Style } from "./types.ts";

export type PromptInput = {
  masterPrompt: Pick<MasterPrompt, "body"> | null;
  characters: Pick<Character, "name" | "description" | "personality" | "appearance">[];
  /** The reader's rules and learned preferences, from tasteText. */
  taste?: string;
  /** The writing style picked for this chat. */
  style?: Style | null;
  /** Everything known about the story's world. Only what comes up is sent. */
  facts?: Fact[];
  /** Notes on the parts up to and including the one with the id upto. */
  memory?: { text: string; upto: number };
  parts: (Pick<Part, "instruction" | "text"> & { id?: number })[];
  instruction: string;
  words: number;
  /** How many tokens the model can hold, reply included. */
  context: number;
};

export type Prompt = {
  /** The rules and characters, which are always sent whole. */
  system: string;
  /** Earlier messages and replies, then the new message. */
  turns: { role: "user" | "assistant"; content: string }[];
  /** Words of the story that were sent, and that exist. */
  wordsSent: number;
  wordsTotal: number;
  /** Tokens left for earlier turns. */
  room: number;
  notesUsed: boolean;
  /** Names of the world facts that were sent. */
  factNames: string[];
  /** True when something is left out that the notes don't cover. */
  forgets: boolean;
  /** True when the rules and characters alone leave no room to write. */
  tooLong: boolean;
};

/** Photos show what someone happened to wear that day, and stories shouldn't repeat it in every scene. */
const STYLE_NOTE =
  "Any clothing or style below shows a character's taste, not a fixed outfit. Dress them to suit each scene, the weather and the occasion, and change clothes when it makes sense. An outfit named in the story or a message comes first.";

const NOTES_NOTE =
  "Notes on the earlier part of this chat, which is too long to show. Treat them as true and stay consistent with them, but don't retell them.";

const QUESTION =
  /^((who|what|what's|whats|where|when|why|how|which|is|are|was|were|do|does|did|can you|could you)\b[^\n]*\?|(list|summarize|explain|remind me|tell me)\b[^\n]*)\s*$/i;

/** Asked about the story rather than telling it on. Models left to decide this themselves often write a scene anyway. */
export const isQuestion = (message: string) => QUESTION.test(message.trim());

/** Without this, writers warm up with weather and backstory to fill the word count, or hand the message back as the story. */
const direct = (words: number, taste: string) => `HOW TO REPLY:
Write the next scene of the story: at least ${Math.round(words * 0.8)} words and about ${words}, unless your rules set a length. My message says what happens in it. Bring that to life in new sentences instead of repeating mine. If it also says how I like the writing, do that, but still write the whole scene.${taste && " Follow the reader's rules and likes."} Get to the point: what happens in my message must already be under way in the first two sentences, with no build-up, scenery, backstory or recap before it. After that, every paragraph has to change something through action or dialogue. When my message has been covered, go on to what happens next until the scene is long enough. Don't repeat earlier text, summarize or add comments.`;

const countWords = (text: string) => text.split(/\s+/).filter(Boolean).length;

/** The end of the text that fits, starting at a paragraph or sentence where possible. */
function lastTokens(text: string, tokens: number): string {
  if (estimateTokens(text) <= tokens) return text;
  let tail = text.slice(-tokens * 4);
  while (tail && estimateTokens(tail) > tokens) tail = tail.slice(Math.ceil(tail.length / 10));
  const start = tail.search(/\n\n|[.!?]["'\u201d\u2019]?\s/);
  return start >= 0 && start < tail.length / 2 ? tail.slice(start + 2).trim() : tail.trim();
}

type Packed = { room: number; earlier: Prompt["turns"]; wordsSent: number; kept: number };

/** Fits as much of the end of the chat as there is room for. kept counts the parts that are there whole. */
function pack(parts: PromptInput["parts"], room: number, gap: string): Packed {
  const earlier: Prompt["turns"] = [];
  let left = room;
  let wordsSent = 0;
  let whole = 0;
  for (const part of parts.toReversed()) {
    const said = part.instruction.trim() || "Continue.";
    const text = part.text.trim();
    // Each turn costs a few tokens of markers too.
    const fits = left - estimateTokens(said) - 20;
    const kept = fits >= estimateTokens(text) ? text : fits > 100 ? lastTokens(text, fits) : "";
    if (kept) {
      earlier.unshift({ role: "user", content: said }, { role: "assistant", content: kept });
      wordsSent += countWords(kept);
    }
    if (kept !== text) {
      if (earlier.length > 0) earlier[0].content = `(${gap})\n\n${earlier[0].content}`;
      break;
    }
    whole++;
    left = fits - estimateTokens(text);
  }
  return { room, earlier, wordsSent, kept: whole };
}

/**
 * Builds what the AI is sent. If a long chat doesn't fit, its oldest turns are left out and the story notes go in their
 * place. The rules and characters are never left out.
 */
export function buildPrompt({ masterPrompt, characters, taste = "", style, facts = [], memory, parts, instruction, words, context }: PromptInput): Prompt {
  const profiles = characters.map((c) =>
    [
      `## ${c.name}`,
      c.description.trim() && `Description: ${c.description.trim()}`,
      c.appearance.trim() && `Appearance: ${c.appearance.trim()}`,
      c.personality.trim() && `Personality: ${c.personality.trim()}`,
    ]
      .filter(Boolean)
      .join("\n"),
  );
  const systemWith = (notes: string) =>
    [
      masterPrompt?.body.trim(),
      profiles.length > 0 && `# CHARACTERS\n\n${STYLE_NOTE}\n\n${profiles.join("\n\n")}`,
      notes && `# THE STORY SO FAR\n\n${NOTES_NOTE}\n\n${notes}`,
      styleText(style),
      taste,
    ]
      .filter(Boolean)
      .join("\n\n");
  const fallback = parts.length > 0 ? "Continue the story from where it stops." : "Write the opening of the story.";
  const said = instruction.trim() || fallback;
  const recent = parts.slice(-2).map((part) => `${part.instruction}\n${part.text}`).join("\n");
  const known = factsFor(facts, said, recent, Math.floor(context * 0.06));
  // Goes with the message, not the rules: a change up there would make the model read the whole chat again.
  const world = known.length > 0 ? `FACTS ABOUT THIS WORLD:\n${known.map((f) => `- ${f.name}: ${f.body.trim()}`).join("\n")}\nKeep to these where they matter, but don't recite them.\n\n` : "";
  const message = world + (isQuestion(said)
    ? `${said}\n\n(This is a question about the story. Answer it in a few plain sentences. Don't write a scene.)`
    : `${examplesFor(style, `${said}\n${recent.slice(-1500)}`)}MY MESSAGE:\n${said}\n\n${direct(words, taste)}`);

  const newest = parts.at(-1)?.text ?? "";
  const least = newest ? Math.min(300, estimateTokens(newest)) : 0;
  // The 200 covers the model's own chat markers.
  const roomWith = (system: string) => context - maxReplyTokens(words) - 200 - estimateTokens(`${system}\n\n${message}`);

  let system = systemWith("");
  let packed = pack(parts, roomWith(system), "The beginning of this chat is left out.");
  let notesUsed = false;
  if (packed.kept < parts.length && memory?.text.trim()) {
    const fuller = systemWith(memory.text.trim());
    if (roomWith(fuller) >= least) {
      system = fuller;
      packed = pack(parts, roomWith(fuller), "What came before this is in the notes.");
      notesUsed = true;
    }
  }
  const leftOut = parts.slice(0, parts.length - packed.kept);
  return {
    system,
    turns: [...packed.earlier, { role: "user", content: message }],
    wordsSent: packed.wordsSent,
    wordsTotal: parts.reduce((sum, part) => sum + countWords(part.text), 0),
    room: packed.room,
    notesUsed,
    factNames: known.map((f) => f.name),
    forgets: leftOut.some((part) => !notesUsed || (part.id ?? Infinity) > memory!.upto),
    tooLong: packed.room < least,
  };
}

export const promptText = ({ system, turns }: Prompt) =>
  [
    system && `# RULES AND CHARACTERS\n\n${system}`,
    ...turns.map(({ role, content }) => `# ${role === "user" ? "YOU" : "AI"}\n\n${content}`),
  ]
    .filter(Boolean)
    .join("\n\n");

export const TOO_LONG =
  "The master prompt, characters and reply length don't fit in this model's memory. Pick a shorter reply, or raise the memory in Settings.";
