import { estimateTokens, maxReplyTokens } from "./cost.ts";
import type { Character, MasterPrompt, Part } from "./types.ts";

export type PromptInput = {
  masterPrompt: Pick<MasterPrompt, "body"> | null;
  characters: Pick<Character, "name" | "description" | "personality" | "appearance">[];
  /** The reader's rules and learned preferences, from tasteText. */
  taste?: string;
  parts: Pick<Part, "instruction" | "text">[];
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
  /** True when the rules and characters alone leave no room to write. */
  tooLong: boolean;
};

/** Photos show what someone happened to wear that day, and stories shouldn't repeat it in every scene. */
const STYLE_NOTE =
  "Any clothing or style below shows a character's taste, not a fixed outfit. Dress them to suit each scene, the weather and the occasion, and change clothes when it makes sense. An outfit named in the story or a message comes first.";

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

/** Builds what the AI is sent. If a long chat doesn't fit, its oldest turns are left out, never the rules or characters. */
export function buildPrompt({ masterPrompt, characters, taste = "", parts, instruction, words, context }: PromptInput): Prompt {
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
  const system = [masterPrompt?.body.trim(), profiles.length > 0 && `# CHARACTERS\n\n${STYLE_NOTE}\n\n${profiles.join("\n\n")}`, taste]
    .filter(Boolean)
    .join("\n\n");
  const fallback = parts.length > 0 ? "Continue the story from where it stops." : "Write the opening of the story.";
  const said = instruction.trim() || fallback;
  const message = isQuestion(said)
    ? `${said}\n\n(This is a question about the story. Answer it in a few plain sentences. Don't write a scene.)`
    : `MY MESSAGE:\n${said}\n\n${direct(words, taste)}`;

  // The 200 covers the model's own chat markers.
  const room = context - maxReplyTokens(words) - 200 - estimateTokens(`${system}\n\n${message}`);
  const earlier: Prompt["turns"] = [];
  let left = room;
  let wordsSent = 0;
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
      if (earlier.length > 0) earlier[0].content = `(The beginning of this chat is left out.)\n\n${earlier[0].content}`;
      break;
    }
    left = fits - estimateTokens(text);
  }
  const newest = parts.at(-1)?.text ?? "";
  return {
    system,
    turns: [...earlier, { role: "user", content: message }],
    wordsSent,
    wordsTotal: parts.reduce((sum, part) => sum + countWords(part.text), 0),
    tooLong: room < (newest ? Math.min(300, estimateTokens(newest)) : 0),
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
