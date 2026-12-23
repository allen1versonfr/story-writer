import { castOf } from "./cast.ts";
import { type Finish, type Message, streamReply } from "./ai.ts";
import { actualCost, estimateTokens, maxReplyTokens } from "./cost.ts";
import { readyModel } from "./ollama.ts";
import { learnFrom } from "./learn.ts";
import { matchPictures } from "./pictures.ts";
import { buildPrompt, isQuestion, promptText, TOO_LONG } from "./prompt.ts";
import * as store from "./store.ts";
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
export const lastWriting = () => (running.size > 0 ? Date.now() : (shared.storyLastWriting ?? 0));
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
export function findPictures(partId: number): Promise<number> {
  const part = store.getPart(partId);
  if (!part) throw new Error("This part no longer exists.");
  return exclusively(part.storyId, async ({ signal }) => {
    const settings = await readyModel(store.getSettings().writing);
    return (await matchPictures(partId, settings, signal)).length;
  });
}

/** Asks for the next part and saves it. Text that arrived before a stop or failure is saved too: it was paid for. */
export const writeNextPart = (
  storyId: number,
  instruction: string,
  words: number,
  onText: (text: string) => void,
  extras: Extras = {},
) => exclusively(storyId, (controller) => write(controller, storyId, instruction, words, onText, extras));

type Extras = {
  onSaved?: (partId: number) => void;
  onPicture?: (picture: Picture) => void;
  /** The newest part, when trying it again. It is deleted only once a whole new one has arrived. */
  replaces?: number;
  /** What the reader wants changed about the part being replaced. */
  feedback?: string;
};

const isStub = (text: string, words: number) => {
  const written = text.split(/\s+/).filter(Boolean).length;
  return written > 0 && written < Math.min(60, words * 0.35);
};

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
  const cast = castOf(store.listCharacters(), story.characterIds);
  const prompt = buildPrompt({
    masterPrompt: store.listPrompts().find((p) => p.id === story.promptId) ?? null,
    characters: cast,
    taste: tasteText(store.getTaste()),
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
    const listen = async () => {
      const reply = streamReply(settings, messages, maxReplyTokens(words), controller.signal);
      for (let next = await reply.next(); ; next = await reply.next()) {
        if (next.done) return next.value;
        text += next.value;
        onText(next.value);
      }
    };
    finish = await listen();
    // Small models sometimes stop after a line or two. Free ones get one push to finish the scene.
    if (settings.service !== "online" && finish.reason === "stop" && isStub(text, words) && !isQuestion(instruction)) {
      messages.push({ role: "assistant", content: text }, { role: "user", content: `That was too short. Carry straight on from its last line and finish the scene, about ${words} words more. Don't repeat any of it.` });
      text = `${text.trimEnd()}\n\n`;
      onText("\n\n");
      finish = await listen();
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
    text: text.trim(),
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
