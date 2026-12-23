import { askOnce } from "./ai.ts";
import { castOf } from "./cast.ts";
import { estimateTokens } from "./cost.ts";
import { readyModel } from "./ollama.ts";
import { paragraphs } from "./paragraphs.ts";
import { buildPrompt, isQuestion } from "./prompt.ts";
import * as store from "./store.ts";
import { tasteText } from "./taste.ts";
import type { ModelSettings, Part, Story } from "./types.ts";

type Job = { abort: AbortController; done: Promise<void> };
// Next.js can load this module more than once, so the jobs live on globalThis.
const shared = globalThis as typeof globalThis & { storyNotes?: Map<number, Job> };
const jobs = (shared.storyNotes ??= new Map());

const HAPPENED = "WHAT HAPPENED";
const STANDS = "HOW THINGS STAND";
const REPLY_TOKENS = 900;
/** Given more at once, small models note the main thread and miss a promise or an injury in the middle. */
const PASSAGE_TOKENS = 800;

/** The most tokens the notes may take up. */
const notesLimit = (context: number) => Math.min(1200, Math.floor(context * 0.08));

const lines = { type: "array", items: { type: "string" } };
const NOTE_SCHEMA = { type: "object", properties: { facts: { ...lines, maxItems: 10 }, now: { ...lines, maxItems: 6 } }, required: ["facts", "now"] };
const SHORTEN_SCHEMA = { type: "object", properties: { happened: lines }, required: ["happened"] };

/** Goes below the passage. Above it, or split by kind of fact, small models missed about half of what mattered. */
const TASK = `Above is a passage from a long story. Write notes on it, so its writer remembers it later. Don't continue the story.
- facts: go through the passage paragraph by paragraph, from the first to the last. Note each fact that could matter many chapters later: what someone did, found, hid, lost or broke, injuries, promises, lies, secrets, and what people revealed. One short past tense sentence each, with everyone's names and exact details. Skip moods, gestures and small talk.
- now: at most 6 short lines on where things stand at the end: where people are, what they are to each other, what they plan, and open questions. Keep earlier lines that are still true.
Reply only with JSON.`;

export type Notes = { happened: string[]; now: string[] };

/** Reads notes back, however the reader has edited them. Without the second heading, everything counts as events. */
export function readNotes(text: string): Notes {
  const all = paragraphs(text).map((line) => line.replace(/^[-*]\s*/, ""));
  const split = all.findIndex((line) => line.toUpperCase().startsWith(STANDS));
  const [first, second] = split < 0 ? [all, []] : [all.slice(0, split), all.slice(split + 1)];
  return { happened: first.filter((line) => line.toUpperCase() !== HAPPENED), now: second };
}

export function writeNotes({ happened, now }: Notes): string {
  const list = (title: string, some: string[]) => some.length > 0 && `${title}\n${some.map((line) => `- ${line}`).join("\n")}`;
  return [list(HAPPENED, happened), list(STANDS, now)].filter(Boolean).join("\n\n");
}

const strings = (value: unknown) =>
  (Array.isArray(value) ? value : [])
    .filter((line): line is string => typeof line === "string")
    .map((line) => line.replace(/\s+/g, " ").trim().slice(0, 300))
    .filter(Boolean);

const wordsOf = (line: string) => new Set(line.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []);

/** Adds the lines that aren't mostly there already in other words. */
export function withNew(old: string[], added: string[]): string[] {
  const all = [...old];
  for (const line of added) {
    const mine = wordsOf(line);
    const known = all.some((other) => {
      const theirs = wordsOf(other);
      return [...mine].filter((word) => theirs.has(word)).length >= 0.75 * mine.size;
    });
    if (!known) all.push(line);
  }
  return all;
}

const size = (part: Part) => estimateTokens(part.instruction) + estimateTokens(part.text) + 20;

/**
 * The parts that should go into the notes now: none while everything fits. It starts a little before the memory is
 * full and then makes plenty of room, so notes are ready in time and most replies need no update.
 */
export function partsToNote(story: Story): Part[] {
  const { context } = store.getSettings().writing;
  const { room } = buildPrompt({
    masterPrompt: store.listPrompts().find((p) => p.id === story.promptId) ?? null,
    characters: castOf(store.listCharacters(), story.characterIds, story.personalities),
    taste: tasteText(store.getTaste()),
    parts: [],
    instruction: "",
    words: story.replyWords,
    context,
  });
  const space = room - notesLimit(context);
  const fresh = story.parts.filter((part) => part.id > story.memoryUpto);
  let left = fresh.reduce((sum, part) => sum + size(part), 0);
  if (left <= space * 0.9) return [];
  const due: Part[] = [];
  // The newest reply is always sent as it is, and may still be tried again.
  for (const part of fresh.slice(0, -1)) {
    if (left <= space * 0.6) break;
    due.push(part);
    left -= size(part);
  }
  return due;
}

/** Splits text at paragraphs into pieces of at most this many tokens, as far as its paragraphs allow. */
export function pieces(text: string, tokens: number): string[] {
  const found: string[] = [];
  for (const line of paragraphs(text)) {
    const longer = found.length > 0 ? `${found.at(-1)}\n\n${line}` : "";
    if (longer && estimateTokens(longer) <= tokens) found[found.length - 1] = longer;
    else found.push(line);
  }
  return found;
}

/** Parts that fit in one question together. A part too long for one stays alone and is read in pieces. */
function batches(parts: Part[], tokens: number): Part[][] {
  const found: Part[][] = [];
  let used = Infinity;
  for (const part of parts) {
    used += size(part);
    if (used <= tokens) found.at(-1)!.push(part);
    else {
      found.push([part]);
      used = size(part);
    }
  }
  return found;
}

async function takeNotes(storyId: number, signal: AbortSignal) {
  const story = store.getStory(storyId);
  const due = story ? partsToNote(story) : [];
  if (!story || due.length === 0) return;
  const settings = await readyModel(store.getSettings().writing);
  const limit = notesLimit(settings.context);
  const most = Math.min(PASSAGE_TOKENS, settings.context - limit - REPLY_TOKENS - 600);
  let notes = readNotes(story.memory);
  for (const batch of batches(due, most)) {
    // An answer to a question about the story isn't something that happened in it.
    const text = batch.filter((part) => !isQuestion(part.instruction)).map((part) => part.text).join("\n\n");
    for (const passage of pieces(text, most)) notes = await addPassage(notes, passage, settings, limit, batch.at(-1)!.id, signal);
    signal.throwIfAborted();
    // Saved after each batch, so being interrupted loses little.
    store.saveNotes(storyId, writeNotes(notes), batch.at(-1)!.id);
  }
}

async function addPassage(notes: Notes, passage: string, settings: ModelSettings, limit: number, partId: number, signal: AbortSignal): Promise<Notes> {
  const ask = async (content: string, schema: object) => {
    const reply = await askOnce(settings, { role: "user", content }, REPLY_TOKENS, signal, schema);
    store.addCost(partId, reply);
    return (reply.json ?? {}) as Record<string, unknown>;
  };
  const before = notes.now.length > 0 ? `HOW THINGS STOOD BEFORE:\n${notes.now.map((line) => `- ${line}`).join("\n")}\n\n` : "";
  const reply = await ask(`${before}PASSAGE:\n${passage}\n\n---\n\n${TASK}`, NOTE_SCHEMA);
  const added = strings(reply.facts);
  const now = strings(reply.now);
  if (added.length === 0 && now.length === 0) throw new Error("The model's story notes couldn't be read.");
  const next = { happened: withNew(notes.happened, added), now: now.length > 0 ? now : notes.now };
  if (estimateTokens(writeNotes(next)) <= limit) return next;

  const target = Math.max(5, Math.floor(next.happened.length / 2));
  const shorter = await ask(
    `These are the events of a story so far, oldest first. Shorten the list to at most ${target} lines. Merge events that belong together, keep names, causes and anything that can't be undone, and leave out what no longer matters. Reply only with JSON.\n\n${next.happened.map((line) => `- ${line}`).join("\n")}`,
    { ...SHORTEN_SCHEMA, properties: { happened: { ...lines, maxItems: target } } },
  );
  const merged = strings(shorter.happened);
  if (merged.length > 0) next.happened = merged;
  // The opening is kept because the rest of a story usually depends on it.
  while (next.happened.length > 2 && estimateTokens(writeNotes(next)) > limit) next.happened.splice(1, 1);
  return next;
}

export const isNoting = (storyId?: number) => (storyId === undefined ? jobs.size > 0 : jobs.has(storyId));

/** Brings a chat's notes up to date in the background, if it has outgrown the model's memory. */
export function startNotes(storyId: number) {
  const story = store.getStory(storyId);
  if (jobs.has(storyId) || !story || partsToNote(story).length === 0) return;
  const abort = new AbortController();
  const done = takeNotes(storyId, abort.signal)
    // The chat works without them, and the next reply tries again.
    .catch((error) => void (abort.signal.aborted || console.error(error)))
    .finally(() => void jobs.delete(storyId));
  jobs.set(storyId, { abort, done });
}

/** Ends note taking, in one chat or all, and waits until the model is free. Finished batches are kept. */
export async function stopNotes(storyId?: number) {
  const some = [...jobs].filter(([id]) => storyId === undefined || id === storyId).map(([, job]) => job);
  for (const job of some) job.abort.abort();
  await Promise.all(some.map((job) => job.done));
}
