import { askOnce } from "./ai.ts";
import { isWriting } from "./generate.ts";
import { stopNotes } from "./memory.ts";
import { readyModel } from "./ollama.ts";
import * as store from "./store.ts";
import { chunksOf, countWords, FEWEST_WORDS, measure, mergePassages, passagesFrom } from "./style.ts";
import type { ModelSettings, StyleState } from "./types.ts";

type Job = StyleState & { abort: AbortController };
// Next.js can load this module more than once, so the job lives on globalThis.
const shared = globalThis as typeof globalThis & { storyStyle?: Job };

const ASPECTS = {
  view: ["Point of view", "point of view and tense"],
  sentences: ["Sentences", "how long they are, how they vary, how plain or rich the words are"],
  pace: ["Pace", "how fast things happen, and how much is shown moment by moment or skipped"],
  dialogue: ["Dialogue", "how much there is, how people talk, how it is tagged"],
  detail: ["Detail", "what gets described, with which senses, and how closely"],
  tone: ["Tone", "the mood, and how openly feelings are told"],
  scenes: ["Scenes", "how they open and how they end"],
  habits: ["Habits", "anything else this writer does often, or never does"],
} as const;

const SCHEMA = {
  type: "object",
  properties: Object.fromEntries(Object.keys(ASPECTS).map((key) => [key, { type: "string" }])),
  required: Object.keys(ASPECTS),
};

const FORM = `Reply only with JSON holding these texts:
${Object.entries(ASPECTS).map(([key, [, about]]) => `- ${key}: ${about}`).join("\n")}
Make each one an order to another writer, such as "Keep most sentences under twelve words", with at most 30 words. Be concrete: say what to do, not that it is good. Never mention names, places, objects or events from the text.`;

const READ = `Below is part of a story. Work out how it is written, so another writer can write completely different stories the same way.\n\n${FORM}`;
const MERGE = `Below are notes on how one writer writes, taken from different texts. Turn them into a single guide. Keep what most notes agree on and the most telling details.\n\n${FORM}`;

const LONGEST_ANSWER = 700;

export function readGuide(reply: unknown): string {
  const found = (reply ?? {}) as Record<string, unknown>;
  return Object.entries(ASPECTS)
    .map(([key, [label]]) => [label, typeof found[key] === "string" ? found[key].replace(/\s+/g, " ").trim() : ""])
    .filter(([, text]) => text)
    .map(([label, text]) => `${label}: ${text}`)
    .join("\n");
}

const IDLE: StyleState = { running: false, text: "", error: "", styleId: null, cost: 0 };

export function styleState(): StyleState {
  const { running, text, error, styleId, cost } = shared.storyStyle ?? IDLE;
  return { running, text, error, styleId, cost };
}

export const isLearningStyle = () => shared.storyStyle?.running ?? false;
export const stopLearning = () => shared.storyStyle?.abort.abort();

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function ask(job: Job, settings: ModelSettings, content: string): Promise<string> {
  // A reply being written goes first.
  while (isWriting()) {
    job.abort.signal.throwIfAborted();
    await wait(500);
  }
  await stopNotes();
  const reply = await askOnce(settings, { role: "user", content }, LONGEST_ANSWER, job.abort.signal, SCHEMA);
  job.cost += reply.cost;
  return readGuide(reply.json);
}

async function work(job: Job, name: string, stories: string) {
  const old = job.styleId === null ? undefined : store.getStyle(job.styleId);
  if (job.styleId !== null && !old) throw new Error("This style no longer exists.");
  const settings = await readyModel(store.getSettings().writing);
  const chunks = chunksOf(stories);
  const notes = old?.guide.trim() ? [old.guide.trim()] : [];
  for (const [i, chunk] of chunks.entries()) {
    job.text = chunks.length === 1 ? "Reading your story" : `Reading part ${i + 1} of ${chunks.length}`;
    const found = await ask(job, settings, `${READ}\n\nCOUNTED, SO RELY ON IT: ${measure(chunk)}\n\nSTORY:\n\n${chunk}`);
    if (found) notes.push(found);
  }
  if (notes.length === (old?.guide.trim() ? 1 : 0)) throw new Error("The AI sent back no usable notes. Try again.");
  job.text = "Writing the style guide";
  const guide = notes.length === 1 ? notes[0] : await ask(job, settings, `${MERGE}\n\nNOTES:\n\n${notes.join("\n\n---\n\n")}`);
  if (!guide) throw new Error("The AI sent back no usable guide. Try again.");
  job.abort.signal.throwIfAborted();
  // Read again: the reader may have edited it meanwhile.
  const now = old && store.getStyle(old.id);
  if (old && !now) throw new Error("This style was deleted.");
  const passages = mergePassages(now?.passages ?? [], passagesFrom(stories));
  job.styleId = store.saveStyle(now?.id ?? null, { name: now?.name ?? name, guide, passages, examples: now?.examples ?? 1 });
}

/** Reads stories in the background and saves how they are written. Closing the page or locking a phone doesn't stop it. */
export function learnStyle(name: string, stories: string, styleId: number | null) {
  if (isLearningStyle()) throw new Error("The app is already learning from a story. Wait for that to finish.");
  if (countWords(stories) < FEWEST_WORDS) throw new Error(`That's too short to learn from. Add at least ${FEWEST_WORDS} words.`);
  const job: Job = { running: true, text: "Waking up the writing model", error: "", styleId, cost: 0, abort: new AbortController() };
  shared.storyStyle = job;
  work(job, name, stories)
    .catch((error: Error) => (job.error = job.abort.signal.aborted ? "Stopped. Nothing was changed." : error.message))
    .finally(() => (job.running = false));
}
