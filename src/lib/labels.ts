import { askOnce } from "./ai.ts";
import { lastWriting } from "./generate.ts";
import { isVideo } from "./media.ts";
import { inVideo, readScene, SCENE_ONLY, SCENE_SCHEMA } from "./looks.ts";
import { readyModel, unloadModels } from "./ollama.ts";
import { forVision } from "./photos.ts";
import * as store from "./store.ts";
import type { LabelState } from "./types.ts";

type Job = { characterId: number; text: string; error: string; running: boolean; abort: AbortController };
// Next.js can load this module more than once, so the job lives on globalThis.
const shared = globalThis as typeof globalThis & { storyLabels?: Job };

/** Someone who just got a reply is probably about to ask for another. */
const QUIET_MS = 60_000;

const next = (characterId: number) => store.listPhotos(characterId).filter((photo) => !photo.note);

export function labelState(characterId: number): LabelState {
  const job = shared.storyLabels;
  const mine = job?.characterId === characterId ? job : undefined;
  return { running: mine?.running ?? false, text: mine?.text ?? "", error: mine?.error ?? "", left: next(characterId).length };
}

export const stopLabels = () => shared.storyLabels?.abort.abort();

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function work(job: Job) {
  const { signal } = job.abort;
  const settings = await readyModel(store.getSettings().vision);
  const failed = new Set<number>();
  for (;;) {
    // Both models rarely fit on one graphics card, so writing always goes first.
    while (!signal.aborted && Date.now() - lastWriting() < QUIET_MS) {
      job.text = "Paused while you write";
      await wait(1000);
    }
    signal.throwIfAborted();
    const left = next(job.characterId).filter((photo) => !failed.has(photo.id));
    if (left.length === 0) break;
    job.text = `Labeling photos, ${left.length} to go`;
    const images = await forVision(left[0], 640);
    const content = isVideo(left[0].file) ? inVideo(SCENE_ONLY) : SCENE_ONLY;
    const reply = await askOnce(settings, { role: "user", content, images }, 300, signal, SCENE_SCHEMA);
    const note = readScene(reply.json);
    // An analysis may have looked at it in the meantime, and saw more.
    const now = store.getPhoto(left[0].id);
    if (note && now) store.labelPhoto(now.id, now.looks, now.note || note);
    else if (now) failed.add(left[0].id);
  }
  await unloadModels([settings]);
  if (failed.size > 0) throw new Error(`The vision model couldn't label ${failed.size} of them.`);
}

/** Labels the photos that have none, in the background. Closing the page or locking a phone doesn't stop it. */
export function startLabels(characterId: number) {
  if (shared.storyLabels?.running) throw new Error("Photos are already being labeled. Wait for that to finish.");
  const job: Job = { characterId, text: "Waking up the vision model", error: "", running: true, abort: new AbortController() };
  shared.storyLabels = job;
  work(job)
    .catch((error: Error) => (job.error = job.abort.signal.aborted ? "" : error.message))
    .finally(() => (job.running = false));
}

/** After an analysis: free models carry on with whatever has no label yet. */
export function labelTheRest(characterId: number) {
  if (store.getSettings().vision.service === "online" || shared.storyLabels?.running || next(characterId).length === 0) return;
  startLabels(characterId);
}
