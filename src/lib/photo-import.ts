import { nameFromFolder } from "./folder-name.ts";
import { labelTheRest } from "./labels.ts";
import { explainMega, LARGEST, openMegaLink } from "./mega.ts";
import { modelStatus } from "./ollama.ts";
import { addPhoto, analyzePhotos, removeCharacter } from "./photos.ts";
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

const count = (n: number) => `${n} ${n === 1 ? "photo" : "photos"}`;

async function work(job: Job, link: string) {
  const { signal } = job.abort;
  const { name, pictures, unreadable } = await openMegaLink(link);
  signal.throwIfAborted();
  const isNew = job.characterId === null;
  const characterId =
    job.characterId ??
    store.saveCharacter(null, { name: nameFromFolder(name), description: "", personality: "", appearance: "" });
  let added = 0;
  let repeats = 0;
  let failed = 0;
  let problem = "";
  for (const [i, picture] of pictures.entries()) {
    if (signal.aborted) break;
    job.text = `Getting photo ${i + 1} of ${pictures.length} from MEGA`;
    try {
      if ((picture.size ?? 0) > LARGEST) throw new Error("Larger than 40 MB.");
      const bytes = await picture.downloadBuffer({});
      if (await addPhoto(characterId, picture.name ?? "photo", bytes)) added++;
      else repeats++;
      // Known to the page only once it has something to show.
      job.characterId = characterId;
      job.name = store.listCharacters().find((c) => c.id === characterId)?.name ?? "";
    } catch (error) {
      failed++;
      problem = explainMega(error);
      if (/download limit|reach MEGA/.test(problem)) break;
      // One of our own messages about a single picture, such as its size.
      problem = problem.replace("MEGA had a problem: ", "");
    }
  }
  if (added + repeats === 0) {
    if (isNew) removeCharacter(characterId);
    signal.throwIfAborted();
    throw new Error(problem);
  }
  job.note = [
    `Added ${count(added)}.`,
    repeats > 0 && `${count(repeats)} already here.`,
    unreadable > 0 && `Skipped ${count(unreadable)} in a format this app can't read, such as HEIC.`,
    failed > 0 && `Couldn't add ${count(failed)}. ${problem}`,
  ]
    .filter(Boolean)
    .join(" ");
  signal.throwIfAborted();

  const { vision } = store.getSettings();
  // Online models cost money, so there the character's page shows the price and waits for a click.
  if (!isNew || vision.service === "online" || !(await modelStatus(vision)).active) return;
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
