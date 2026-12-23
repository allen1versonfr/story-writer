import { castOf } from "./cast.ts";
import { askOnce, type Finish, type Message, streamReply } from "./ai.ts";
import { actualCost, estimateTokens, maxReplyTokens } from "./cost.ts";
import { temperatureOf } from "./creativity.ts";
import { IDEA_WORDS, ideaMessages, IDEAS_SCHEMA, readIdeas } from "./ideas.ts";
import { readyModel } from "./ollama.ts";
import { learnFrom } from "./learn.ts";
import { isNoting, startNotes, stopNotes } from "./memory.ts";
import { matchPictures } from "./pictures.ts";
import { buildPrompt, isQuestion, promptText, TOO_LONG } from "./prompt.ts";
import * as store from "./store.ts";
import { styleText } from "./style.ts";
import { tasteText } from "./taste.ts";
import type { ModelSettings, Picture } from "./types.ts";

export type Outcome = { partId: number | null; note: string };

const BUSY = "This chat is already being written. Wait for that reply to finish.";

// Next.js can load this module more than once, so requests in progress live on globalThis.
const shared = globalThis as typeof globalThis & {
  storyRequests?: Map<number, AbortController>;
  storyRuns?: Map<number, Run>;
  storyLastWriting?: number;
};
const running = (shared.storyRequests ??= new Map());

/** Everything about a chat's latest reply, so a page that lost its connection can catch up. */
export type Run = {
  id: string;
  message: string;
  replaces?: number;
  text: string;
  pictures: Picture[];
  /** The saved part, once the text is complete and only pictures and learning remain. */
  partId: number | null;
  end: { done: Outcome } | { error: string } | null;
};
const runs = (shared.storyRuns ??= new Map());

/** The reply with this id, or without one, whatever is being written now. */
export function findRun(storyId: number, id?: string): Run | null {
  const run = runs.get(storyId);
  return run && (id ? run.id === id : !run.end) ? run : null;
}

export type LiveEvent = { text: string } | { picture: Picture } | { saved: number };

type ReplyRequest = { storyId: number; instruction: string; words: number; replaces?: number; feedback?: string };

/** Writes the next part and keeps a record of it. Failures come back as an event, never as an exception. */
export async function runReply(id: string, request: ReplyRequest, send: (event: LiveEvent) => void) {
  const { storyId, instruction, words, replaces, feedback } = request;
  if (running.has(storyId)) return { error: BUSY };
  const run: Run = { id, message: instruction, replaces, text: "", pictures: [], partId: null, end: null };
  runs.set(storyId, run);
  const onText = (text: string) => {
    run.text += text;
    send({ text });
  };
  const onPicture = (picture: Picture) => {
    run.pictures.push(picture);
    send({ picture });
  };
  const onSaved = (partId: number) => {
    run.partId = partId;
    send({ saved: partId });
  };
  run.end = await writeNextPart(storyId, instruction, words, onText, { onPicture, onSaved, replaces, feedback }).then(
    (done) => ({ done }),
    (error) => ({ error: error instanceof Error ? error.message : "Writing failed." }),
  );
  return run.end;
}

export const isWriting = (storyId?: number) => (storyId === undefined ? running.size > 0 : running.has(storyId));
/** When something was last being written: now, if it still is. */
export const lastWriting = () => (running.size > 0 || isNoting() ? Date.now() : (shared.storyLastWriting ?? 0));
export const stopWriting = (storyId: number) => running.get(storyId)?.abort();

/** Runs one request at a time for a story, and lets stopWriting end it. */
async function exclusively<T>(storyId: number, work: (controller: AbortController) => Promise<T>): Promise<T> {
  if (running.has(storyId)) throw new Error(BUSY);
  const controller = new AbortController();
  running.set(storyId, controller);
  try {
    return await work(controller);
  } finally {
    running.delete(storyId);
    shared.storyLastWriting = Date.now();
  }
}

/** Chooses photos for a part that is already written. Returns how many fit. */
export async function findPictures(partId: number): Promise<number> {
  const part = store.getPart(partId);
  if (!part) throw new Error("This part no longer exists.");
  await stopNotes();
  return exclusively(part.storyId, async ({ signal }) => {
    const settings = await readyModel(store.getSettings().writing);
    return (await matchPictures(partId, settings, signal)).length;
  });
}

const LONGEST_PASSAGE = 6000;

/** Writes a selected passage anew, as asked, and returns it with the space around it as it was. Saves nothing. */
export async function rewritePassage(partId: number, text: string, start: number, end: number, wish: string, gone: AbortSignal): Promise<string> {
  const part = store.getPart(partId);
  if (!part) throw new Error("This part no longer exists.");
  const [, lead, passage, trail] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text.slice(start, end))!;
  if (!passage) throw new Error("Select some text first.");
  if (passage.length > LONGEST_PASSAGE) throw new Error("That's too much at once. Select at most about 1,000 words.");
  await stopNotes();
  return exclusively(part.storyId, async ({ signal }) => {
    const settings = await readyModel(store.getSettings().writing);
    const content = [
      styleText(store.getStyle(store.getStory(part.storyId)?.styleId ?? null)),
      tasteText(store.getTaste()),
      `# BEFORE THE PASSAGE\n\n${text.slice(0, start).slice(-2000).trim() || "(The reply starts with the passage.)"}`,
      `# THE PASSAGE\n\n${passage}`,
      `# AFTER THE PASSAGE\n\n${text.slice(end).slice(0, 1000).trim() || "(The reply ends with the passage.)"}`,
      `Rewrite only the passage. What I want: ${wish.trim().slice(0, 600)}\nKeep its events, names, point of view and tense, except where I asked for something else. It has to read on smoothly from the text before it and into the text after it, without repeating either. Reply with the new passage only.`,
    ]
      .filter(Boolean)
      .join("\n\n");
    const most = estimateTokens(passage) * 3 + 200;
    if (estimateTokens(content) + most > settings.context) throw new Error("That's too much for this model's memory. Select less.");
    const reply = await askOnce(settings, { role: "user", content }, most, AbortSignal.any([signal, gone]));
    store.addCost(partId, reply);
    if (!reply.text) throw new Error("The AI sent back nothing. Try again.");
    return lead + reply.text + trail;
  });
}

/** Suggests three ways on from the end of a chat, other than those already seen. */
export async function suggestIdeas(storyId: number, seen: string[], gone: AbortSignal): Promise<string[]> {
  await stopNotes();
  return exclusively(storyId, async ({ signal }) => {
    const story = store.getStory(storyId);
    const last = story?.parts.at(-1);
    if (!story || !last) throw new Error("Write the first scene, then ask for ideas.");
    const settings = await readyModel(store.getSettings().writing);
    const prompt = buildPrompt({
      masterPrompt: store.listPrompts().find((p) => p.id === story.promptId) ?? null,
      characters: castOf(store.listCharacters(), story.characterIds, story.personalities),
      taste: tasteText(store.getTaste()),
      style: store.getStyle(story.styleId),
      facts: store.listFacts(),
      memory: { text: story.memory, upto: story.memoryUpto },
      parts: story.parts,
      instruction: "",
      // Room for the suggestions seen before, which take the place of the longer instructions for a scene.
      words: IDEA_WORDS * 3,
      context: settings.context,
    });
    if (prompt.tooLong) throw new Error(TOO_LONG);
    // Without some chance, asking twice would bring the same ideas.
    const reply = await askOnce(settings, ideaMessages(prompt, seen), IDEA_WORDS * 3, AbortSignal.any([signal, gone]), IDEAS_SCHEMA, 0.9);
    store.addCost(last.id, reply);
    const ideas = readIdeas(reply.json);
    if (ideas.length === 0) throw new Error("No usable ideas came back. Try again.");
    return ideas;
  });
}

/** Asks for the next part and saves it. Text that arrived before a stop or failure is saved too: it was paid for. */
export async function writeNextPart(
  storyId: number,
  instruction: string,
  words: number,
  onText: (text: string) => void,
  extras: Extras = {},
): Promise<Outcome> {
  // Notes can wait. Whatever is still missing is picked up again below.
  await stopNotes();
  const outcome = await exclusively(storyId, (controller) => write(controller, storyId, instruction, words, onText, extras));
  startNotes(storyId);
  return outcome;
}

type Extras = {
  onSaved?: (partId: number) => void;
  onPicture?: (picture: Picture) => void;
  /** The newest part, when trying it again. It is deleted only once a whole new one has arrived. */
  replaces?: number;
  /** What the reader wants changed about the part being replaced. */
  feedback?: string;
};

const countWords = (text: string) => text.split(/\s+/).filter(Boolean).length;

/** Someone who asks for short replies shouldn't get them stretched. "Short hair" and "short sentences" don't count. */
const WANTS_SHORT =
  /\b(short|brief|concise)\w* (repl|answer|scene|response|chapter|part\b|message)|\b(repl|answer|scene|response|chapter|message)\w*( \w+)? (short|brief|concise)|\bkeep (it|this|them) (\w+ )?(short|brief|concise)|\b(under|at most|no more than|max(imum)?( of)?|up to) \d+ words|\b(just|only) (a|one|two|three|\d+)( \w+)? (sentence|line|paragraph)/i;
const MAX_PASSES = 12;
/** A model that adds less than this has nothing more to say. */
const SMALLEST_PASS = 100;

/** Drops a last sentence that was cut off. */
export function wholeSentences(text: string): string {
  const ends = [...text.matchAll(/[.!?\u2026]["'\u201d\u2019*)]*(?=\s|$)/g)];
  const last = ends.at(-1);
  return last && last.index > text.length / 2 ? text.slice(0, last.index + last[0].length) : text;
}

/** Now and then a model repeats the message as a heading, or announces the scene above a divider. Neither is story. */
export const withoutPreamble = (text: string) =>
  text.replace(/^\s*(?:[#*]+\s*)?(?:my )?message:[^\n]*\n+(?=\s*\S)/i, "").replace(/^\s*[^\n]*\b(?:I'll|I will|I'm going to|here's|here is)\b[^\n]*:\s*\n+\s*[-*_]{3,}\s*\n+(?=\s*\S)/i, "");

const carryOn = (words: number) =>
  `Carry straight on from your last line with the next ${words} words of the same story. Don't repeat, sum up or start over. Bring in something new through action or dialogue, and don't round the story off.`;

async function write(
  controller: AbortController,
  storyId: number,
  instruction: string,
  words: number,
  onText: (text: string) => void,
  { onSaved, onPicture, replaces, feedback = "" }: Extras,
): Promise<Outcome> {
  const story = store.getStory(storyId);
  if (!story) throw new Error("This story no longer exists.");
  const retrying = replaces !== undefined && story.parts.at(-1)?.id === replaces;
  const parts = retrying ? story.parts.slice(0, -1) : story.parts;
  const cast = castOf(store.listCharacters(), story.characterIds, story.personalities);
  const masterPrompt = store.listPrompts().find((p) => p.id === story.promptId) ?? null;
  const taste = tasteText(store.getTaste());
  const prompt = buildPrompt({
    masterPrompt,
    characters: cast,
    taste,
    style: store.getStyle(story.styleId),
    facts: store.listFacts(),
    // Notes that already cover the reply being replaced would give it away.
    memory: retrying && story.memoryUpto >= replaces ? undefined : { text: story.memory, upto: story.memoryUpto },
    parts,
    instruction: feedback ? `${instruction.trim() || "Continue."}\n\nYou already tried this once. What I want changed: ${feedback}` : instruction,
    words,
    context: store.getSettings().writing.context,
  });
  store.saveDraft(storyId, instruction, words);
  if (prompt.tooLong) throw new Error(TOO_LONG);

  let text = "";
  let finish: Finish = {};
  let note = "";
  let settings = store.getSettings().writing;
  try {
    settings = await readyModel(settings);
    const messages: Message[] = [...prompt.turns];
    if (prompt.system) messages.unshift({ role: "system", content: prompt.system });
    const listen = async (messages: Message[], most = maxReplyTokens(words)) => {
      const reply = streamReply(settings, messages, most, controller.signal, undefined, temperatureOf(story.creativity));
      for (let next = await reply.next(); ; next = await reply.next()) {
        if (next.done) return next.value;
        text += next.value;
        onText(next.value);
      }
    };
    finish = await listen(messages);
    if (settings.service !== "online" && finish.reason === "length" && wholeSentences(text) !== text && countWords(text) >= words) {
      // Long enough already: it only ran on into the limit.
      text = wholeSentences(text);
      finish = { ...finish, reason: "stop" };
    }
    // Small models stop long before a big word count. Free ones are asked to carry on until the reply is long enough.
    const stretch = settings.service !== "online" && !isQuestion(instruction);
    const enough = WANTS_SHORT.test([masterPrompt?.body, taste, instruction, feedback].join("\n")) ? Math.min(60, words * 0.35) : words * 0.85;
    for (let pass = 1; stretch && pass < MAX_PASSES && finish.reason === "stop"; pass++) {
      const written = countWords(text);
      if (written === 0 || written >= enough) break;
      const soFar = text.trimEnd();
      text = `${soFar}\n\n`;
      onText("\n\n");
      const missing = Math.max(100, Math.min(700, Math.round((words - written) / 50) * 50));
      // Asked for a little more, models write a lot more, so each pass also gets a hard limit.
      const most = Math.min(Math.ceil(missing * 1.6), maxReplyTokens(words) - estimateTokens(text));
      if (most < 100) break;
      finish = await listen([...messages, { role: "assistant", content: soFar }, { role: "user", content: carryOn(missing) }], most);
      if (finish.reason === "length") {
        text = wholeSentences(text);
        finish = { ...finish, reason: "stop" };
      }
      if (countWords(text) - written < SMALLEST_PASS) break;
    }
    if (finish.reason === "length") note = "The reply hit the length limit, so it may stop mid-sentence.";
    if (!text.trim()) throw new Error("The AI service sent back an empty reply. If the model thinks first, turn its thinking off or pick a longer reply.");
  } catch (error) {
    if (controller.signal.aborted) note = "Stopped. What was written so far is in the story.";
    else if (text.trim()) note = `${(error as Error).message} What was written so far is in the story.`;
    else throw error;
    if (!text.trim()) return { partId: null, note: "Stopped before anything was written." };
  }
  const partId = store.addPart(storyId, {
    instruction: instruction.trim(),
    text: withoutPreamble(text).trim(),
    ...actualCost(settings, estimateTokens(promptText(prompt)), text, finish.usage),
  });
  onSaved?.(partId);
  if (retrying && finish.reason) store.deletePart(replaces);
  else if (retrying) note = `${note} The earlier reply is still here too.`;
  // A reply that was cut short is likely to be replaced.
  if (finish.reason === "stop") {
    const learned = await polish(partId, instruction, feedback, story.showPictures === 1, settings, controller.signal, onPicture);
    if (learned.length > 0) note = `Learned for next time: ${learned.join(" ")} You can change that in Rules.`;
  }
  return { partId, note };
}

/** Adds pictures and looks for something to learn. The reply is already safe, so nothing that goes wrong here matters. */
async function polish(
  partId: number,
  instruction: string,
  feedback: string,
  showPictures: boolean,
  settings: ModelSettings,
  signal: AbortSignal,
  onPicture?: (picture: Picture) => void,
): Promise<string[]> {
  try {
    if (showPictures) for (const picture of await matchPictures(partId, settings, signal)) onPicture?.(picture);
    return await learnFrom(partId, instruction, feedback, settings, signal);
  } catch (error) {
    if (!signal.aborted) console.error(error);
    return [];
  }
}
