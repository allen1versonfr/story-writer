import { nameFromFolder } from "./folder-name.ts";
import { labelTheRest } from "./labels.ts";
import { count, LARGEST_PHOTO, LARGEST_VIDEO, looksLikeVideo } from "./media.ts";
import { explainMega, openMegaLink } from "./mega.ts";
import { modelStatus } from "./ollama.ts";
import { addFile, analyzePhotos, removeCharacter } from "./photos.ts";
import * as store from "./store.ts";
import type { ImportState } from "./types.ts";

type Job = ImportState & { abort: AbortController };
// Next.js can load this module more than once, so the job lives on globalThis.
const shared = globalThis as typeof globalThis & { storyImport?: Job };

export const isImporting = () => shared.storyImport?.running ?? false;
export const stopImport = () => shared.storyImport?.abort.abort();

export function importState(): ImportState | null {
  if (!shared.storyImport) return null;
  const { running, text, characterId, name, note, error } = shared.storyImport;
  return { running, text, characterId, name, note, error };
}

async function work(job: Job, link: string) {
  const { signal } = job.abort;
  const { name, pictures, unreadable } = await openMegaLink(link);
  signal.throwIfAborted();
  const isNew = job.characterId === null;
  const characterId =
    job.characterId ??
    store.saveCharacter(null, { name: nameFromFolder(name), description: "", personality: "", appearance: "" });
  const added = { photos: 0, videos: 0 };
  let repeats = 0;
  let failed = 0;
  let problem = "";
  for (const [i, picture] of pictures.entries()) {
    if (signal.aborted) break;
    const video = looksLikeVideo(picture.name ?? "");
    job.text = `Getting ${i + 1} of ${pictures.length} from MEGA${video ? ". Videos take a little longer" : ""}`;
    try {
      if ((picture.size ?? 0) > (video ? LARGEST_VIDEO : LARGEST_PHOTO)) throw new Error(`Larger than ${video ? 400 : 40} MB.`);
      const result = await addFile(characterId, picture.name ?? "photo", picture.download({}), signal);
      if (result.added) added[result.video ? "videos" : "photos"]++;
      else repeats++;
      // Known to the page only once it has something to show.
      job.characterId = characterId;
      job.name = store.listCharacters().find((c) => c.id === characterId)?.name ?? "";
    } catch (error) {
      if (signal.aborted) break;
      failed++;
      problem = explainMega(error);
      if (/download limit|reach MEGA/.test(problem)) break;
      // One of our own messages about a single picture, such as its size.
      problem = problem.replace("MEGA had a problem: ", "");
    }
  }
  if (added.photos + added.videos + repeats === 0) {
    if (isNew) removeCharacter(characterId);
    signal.throwIfAborted();
    throw new Error(problem);
  }
  job.note = [
    added.photos + added.videos > 0 ? `Added ${count(added.photos, added.videos)}.` : "Nothing new to add.",
    repeats > 0 && `${repeats} already here.`,
    unreadable > 0 && `Skipped ${count(unreadable)} in a format this app can't read, such as HEIC.`,
    failed > 0 && `Couldn't add ${failed}. ${problem}`,
  ]
    .filter(Boolean)
    .join(" ");
  signal.throwIfAborted();

  const { vision } = store.getSettings();
  // Online models cost money, so there the character's page shows the price and waits for a click.
  if (vision.service === "online" || !(await modelStatus(vision)).active) return;
  // Someone who already has a written appearance keeps it. New photos only need labels, so stories can use them.
  if (!isNew) return labelTheRest(characterId);
  await analyzePhotos(characterId, [], "", (text) => (job.text = text), signal);
  labelTheRest(characterId);
}

/** Runs on this computer in the background, so locking the phone that asked for it doesn't interrupt it. */
export function startImport(link: string, characterId: number | null) {
  if (isImporting()) throw new Error("Another link is still being added. Wait for it to finish.");
  const job: Job = { running: true, text: "Opening the link", name: "", characterId, note: "", error: "", abort: new AbortController() };
  shared.storyImport = job;
  work(job, link)
    .catch((error: Error) => (job.error = job.abort.signal.aborted ? "Stopped." : error.message))
    .finally(() => (job.running = false));
}
