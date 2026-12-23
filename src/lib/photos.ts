import { createHash, randomUUID } from "node:crypto";
import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { open, readFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import sharp from "sharp";
import { askOnce, type Message } from "./ai.ts";
import { estimateTokens, pickPhotos } from "./cost.ts";
import { isVideo, LARGEST_PHOTO, LARGEST_VIDEO, MOMENTS } from "./media.ts";
import { inVideo, lookAt, readLooks, readScene, settleOn, unanswered } from "./looks.ts";
import { readyModel, unloadModels } from "./ollama.ts";
import { requestsIn } from "./requests.ts";
import { printOf, samePicture } from "./same-picture.ts";
import * as store from "./store.ts";
import type { Photo } from "./types.ts";
import { convert, startsLikeVideo, stills } from "./video.ts";

export const MIME: Record<string, string> = {
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  mp4: "video/mp4",
};

const folder = (characterId: number) => path.join(store.dataDir(), "photos", String(characterId));
export const fileOf = (photo: Photo) => path.join(folder(photo.characterId), photo.file);

/** What this character's photos look like. Works it out for photos added before the app kept track. */
async function printsOf(characterId: number): Promise<string[]> {
  const prints = store.listPrints(characterId);
  const missing = store.listPhotos(characterId).filter((photo) => !prints.has(photo.id) && !isVideo(photo.file));
  for (let i = 0; i < missing.length; i += 4) {
    await Promise.all(
      missing.slice(i, i + 4).map(async (photo) => {
        const print = await readPhoto(photo).then(printOf).catch(() => null);
        if (print === null) return;
        store.savePrint(photo.id, print);
        prints.set(photo.id, print);
      }),
    );
  }
  return [...prints.values()];
}

/** Keeps the original file, unless this character has the picture already, even in another size or format. */
export async function addPhoto(characterId: number, name: string, bytes: Buffer): Promise<boolean> {
  const format = await sharp(bytes).metadata().then((m) => m.format, () => undefined);
  if (!format || !(format in MIME)) throw new Error("Not a JPG, PNG, WebP or GIF picture, or a video.");
  if (!store.listCharacters().some((c) => c.id === characterId)) throw new Error("This character no longer exists.");
  const file = `${createHash("sha256").update(bytes).digest("hex")}.${format}`;
  if (store.listPhotos(characterId).some((photo) => photo.file === file)) return false;
  const print = await printOf(bytes);
  // Two animations can start the same, so those only count as copies when the file is.
  if (format !== "gif" && (await printsOf(characterId)).some((other) => samePicture(print, other))) return false;
  mkdirSync(folder(characterId), { recursive: true });
  writeFileSync(path.join(folder(characterId), file), bytes);
  return store.addPhoto(characterId, file, name.slice(0, 200), print);
}

/** Keeps a converted copy of a video. Named by what came in, so the same video is converted only once. */
async function addVideo(characterId: number, name: string, source: string, hash: string, signal?: AbortSignal): Promise<boolean> {
  if (!store.listCharacters().some((c) => c.id === characterId)) throw new Error("This character no longer exists.");
  const file = `${hash}.mp4`;
  if (store.listPhotos(characterId).some((photo) => photo.file === file)) return false;
  mkdirSync(folder(characterId), { recursive: true });
  const target = path.join(folder(characterId), file);
  const draft = `${source}.mp4`;
  try {
    await convert(source, draft, signal);
    const [still] = await stills(draft, 1);
    writeFileSync(stillOf(target), still);
    renameSync(draft, target);
  } finally {
    rmSync(draft, { force: true });
  }
  return store.addPhoto(characterId, file, name.slice(0, 200));
}

/** Takes in a photo or video of any size without holding a big one in memory. Its contents decide which it is. */
export async function addFile(characterId: number, name: string, bytes: AsyncIterable<Uint8Array>, signal?: AbortSignal) {
  const waiting = path.join(store.dataDir(), "incoming");
  mkdirSync(waiting, { recursive: true });
  const file = path.join(waiting, randomUUID());
  const hash = createHash("sha256");
  let size = 0;
  try {
    const measured = Readable.from(
      (async function* () {
        for await (const chunk of bytes) {
          size += chunk.length;
          if (size > LARGEST_VIDEO) throw new Error("Larger than 400 MB.");
          hash.update(chunk);
          yield chunk;
        }
      })(),
    );
    await pipeline(measured, createWriteStream(file), { signal });
    const start = await open(file);
    const { buffer } = await start.read(Buffer.alloc(16), 0, 16, 0).finally(() => start.close());
    if (startsLikeVideo(buffer)) return { video: true, added: await addVideo(characterId, name, file, hash.digest("hex"), signal) };
    if (size > LARGEST_PHOTO) throw new Error("Larger than 40 MB.");
    return { video: false, added: await addPhoto(characterId, name, await readFile(file)) };
  } finally {
    rmSync(file, { force: true });
  }
}

const stillOf = (file: string) => `${file}.jpg`;

/** The picture itself, or the one that stands for a video. Restored backups come without those, so it can be made again. */
async function picture(photo: Photo): Promise<Buffer> {
  if (!isVideo(photo.file)) return readPhoto(photo);
  const still = stillOf(fileOf(photo));
  if (!existsSync(still)) writeFileSync(still, (await stills(fileOf(photo), 1))[0]);
  return readFile(still);
}

export const readPhoto = (photo: Photo) => readFile(fileOf(photo));

/** A smaller, upright JPEG. xAI takes only JPG and PNG, and re-encoding drops location data. */
const small = (bytes: Buffer, side: number) =>
  sharp(bytes)
    .rotate()
    .resize(side, side, { fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 85 })
    .toBuffer();

export const shrink = async (photo: Photo, side: number) => small(await picture(photo), side);

/** What the vision model is shown: the photo, or a few moments of a video. */
export async function forVision(photo: Photo, side: number): Promise<string[]> {
  if (!isVideo(photo.file)) return [(await shrink(photo, side)).toString("base64")];
  const moments = await stills(fileOf(photo), MOMENTS);
  return Promise.all(moments.map(async (bytes) => (await small(bytes, 512)).toString("base64")));
}

export function removePhotos(ids: number[]) {
  for (const id of ids) {
    const photo = store.getPhoto(id);
    if (!photo) continue;
    store.deletePhoto(id);
    rmSync(fileOf(photo), { force: true });
    rmSync(stillOf(fileOf(photo)), { force: true });
  }
}

export function removeCharacter(id: number) {
  store.deleteCharacter(id);
  rmSync(folder(id), { recursive: true, force: true });
}

export type Analysis = { cost: number; costExact: number; photos: number; looked: number; /** Requests from the Rules page that are missing from the appearance, and why. */ unanswered: string[]; refused: string[] };

/**
 * Has the vision model look at each photo, then writes the character's appearance from what it saw. Without ids it
 * covers the whole folder but looks only at photos it hasn't seen; photos chosen by id are always looked at again. With
 * again, so are the ones the appearance is written from, which brings an old description up to date.
 */
export async function analyzePhotos(
  characterId: number,
  ids: number[],
  currentAppearance: string,
  onProgress: (message: string) => void,
  signal: AbortSignal,
  again = false,
): Promise<Analysis> {
  const photos = store.listPhotos(characterId).filter((photo) => ids.length === 0 || ids.includes(photo.id));
  if (photos.length === 0) throw new Error("Add photos first.");
  const settings = await readyModel(store.getSettings().vision);
  const rules = store.getTaste().looks;
  const [looking, settling] = [lookAt(rules), settleOn(rules)];
  const { wanted, refused } = requestsIn(rules);
  // Each request takes a line in every answer.
  const longest = 700 + wanted.length * 50;
  const describing = pickPhotos(photos);
  const later = photos.filter((photo) => !describing.includes(photo));
  const isNew = (photo: Photo) => again || ids.length > 0 || !photo.looks;
  // Free models label the rest of a big folder in the background afterwards. Paid ones do it here, at the price shown.
  const alsoLook = ids.length > 0 || settings.service === "online" ? later.filter((photo) => ids.length > 0 || !photo.note) : [];
  const total = [...describing.filter(isNew), ...alsoLook].length;
  const result: Analysis = { cost: 0, costExact: 1, photos: describing.length, looked: 0, unanswered: [], refused };

  async function ask(content: string, schema: object, images?: string[]) {
    const message: Message = { role: "user", content, ...(images && { images }) };
    const reply = await askOnce(settings, message, longest, signal, schema);
    result.cost += reply.cost;
    result.costExact = Math.min(result.costExact, reply.costExact);
    if (!reply.text) throw new Error("The vision model sent back nothing. Check that it can read pictures.");
    return reply;
  }

  async function look(photo: Photo): Promise<string> {
    if (!isNew(photo)) return photo.looks;
    const video = isVideo(photo.file);
    onProgress(`Looking at ${video ? "video" : "photo"} ${++result.looked} of ${total}`);
    const { text, json } = await ask(video ? inVideo(looking.question) : looking.question, looking.schema, await forVision(photo, 768));
    const seen = readLooks(json, rules) || text;
    if (describing.length === 1) result.unanswered = unanswered(json, rules);
    // Saved at once, so stopping halfway loses nothing.
    store.labelPhoto(photo.id, seen, readScene(json) || seen.slice(0, 300));
    return seen;
  }

  const looks: string[] = [];
  for (const photo of describing) looks.push(await look(photo));
  let appearance = looks[0];
  if (looks.length > 1) {
    onProgress("Writing the appearance");
    // Full notes on many photos can outgrow a small model's memory, so then every other one is left out.
    let notes = looks;
    while (notes.length > 2 && estimateTokens(settling.question + notes.join("\n\n---\n\n")) > settings.context - longest - 200) notes = notes.filter((_, i) => i % 2 === 0);
    const { text, json } = await ask(`${settling.question}\n\nNOTES:\n\n${notes.join("\n\n---\n\n")}`, settling.schema);
    appearance = readLooks(json, rules) || text;
    result.unanswered = unanswered(json, rules);
  }
  store.replaceAppearance(characterId, currentAppearance, appearance);
  for (const photo of alsoLook) await look(photo);
  // The writing model is needed next, and both rarely fit on one card.
  await unloadModels([settings]);
  return result;
}
