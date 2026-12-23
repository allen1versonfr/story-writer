import { createHash } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { askOnce, type Message } from "./ai.ts";
import { MAX_DESCRIBED } from "./cost.ts";
import { LOOK, LOOK_SCHEMA, MERGE, MERGE_SCHEMA, readLooks, readScene } from "./looks.ts";
import { readyModel, unloadModels } from "./ollama.ts";
import * as store from "./store.ts";
import type { Photo } from "./types.ts";

export const MIME: Record<string, string> = {
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
};

const folder = (characterId: number) => path.join(store.dataDir(), "photos", String(characterId));
const fileOf = (photo: Photo) => path.join(folder(photo.characterId), photo.file);

/** Keeps the original file. Named by its contents, so adding the same folder twice makes no duplicates. */
export async function addPhoto(characterId: number, name: string, bytes: Buffer): Promise<boolean> {
  const format = await sharp(bytes).metadata().then((m) => m.format, () => undefined);
  if (!format || !(format in MIME)) throw new Error("Not a JPG, PNG, WebP or GIF picture.");
  if (!store.listCharacters().some((c) => c.id === characterId)) throw new Error("This character no longer exists.");
  const file = `${createHash("sha256").update(bytes).digest("hex")}.${format}`;
  mkdirSync(folder(characterId), { recursive: true });
  writeFileSync(path.join(folder(characterId), file), bytes);
  return store.addPhoto(characterId, file, name.slice(0, 200));
}

export const readPhoto = (photo: Photo) => readFile(fileOf(photo));

/** A smaller, upright JPEG. xAI takes only JPG and PNG, and re-encoding drops location data. */
export const shrink = async (photo: Photo, side: number) =>
  sharp(await readPhoto(photo))
    .rotate()
    .resize(side, side, { fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 85 })
    .toBuffer();

export function removePhotos(ids: number[]) {
  for (const id of ids) {
    const photo = store.getPhoto(id);
    if (!photo) continue;
    store.deletePhoto(id);
    rmSync(fileOf(photo), { force: true });
  }
}

export function removeCharacter(id: number) {
  store.deleteCharacter(id);
  rmSync(folder(id), { recursive: true, force: true });
}

/** Up to MAX_DESCRIBED photos, spread evenly over the folder. */
export const pickPhotos = <T>(photos: T[]): T[] =>
  photos.length <= MAX_DESCRIBED
    ? photos
    : Array.from({ length: MAX_DESCRIBED }, (_, i) => photos[Math.floor((i * photos.length) / MAX_DESCRIBED)]);

export type Analysis = { cost: number; costExact: number; photos: number; looked: number };

/**
 * Has the vision model look at each photo, then writes the character's appearance from what it saw. Without ids it
 * covers the whole folder but looks only at photos it hasn't seen; photos chosen by id are always looked at again.
 */
export async function analyzePhotos(
  characterId: number,
  ids: number[],
  currentAppearance: string,
  onProgress: (message: string) => void,
  signal: AbortSignal,
): Promise<Analysis> {
  const photos = store.listPhotos(characterId).filter((photo) => ids.length === 0 || ids.includes(photo.id));
  if (photos.length === 0) throw new Error("Add photos first.");
  const settings = await readyModel(store.getSettings().vision);
  const describing = pickPhotos(photos);
  const later = photos.filter((photo) => !describing.includes(photo));
  const isNew = (photo: Photo) => ids.length > 0 || !photo.looks;
  // Free models label the rest of a big folder in the background afterwards. Paid ones do it here, at the price shown.
  const alsoLook = ids.length > 0 || settings.service === "online" ? later.filter((photo) => ids.length > 0 || !photo.note) : [];
  const total = [...describing.filter(isNew), ...alsoLook].length;
  const result: Analysis = { cost: 0, costExact: 1, photos: describing.length, looked: 0 };

  async function ask(content: string, schema: object, image?: string) {
    const message: Message = { role: "user", content, ...(image && { images: [image] }) };
    const reply = await askOnce(settings, message, 700, signal, schema);
    result.cost += reply.cost;
    result.costExact = Math.min(result.costExact, reply.costExact);
    if (!reply.text) throw new Error("The vision model sent back nothing. Check that it can read pictures.");
    return reply;
  }

  async function look(photo: Photo): Promise<string> {
    if (!isNew(photo)) return photo.looks;
    onProgress(`Looking at photo ${++result.looked} of ${total}`);
    const { text, json } = await ask(LOOK, LOOK_SCHEMA, (await shrink(photo, 768)).toString("base64"));
    const seen = readLooks(json) || text;
    // Saved at once, so stopping halfway loses nothing.
    store.labelPhoto(photo.id, seen, readScene(json) || seen.slice(0, 300));
    return seen;
  }

  const looks: string[] = [];
  for (const photo of describing) looks.push(await look(photo));
  let appearance = looks[0];
  if (looks.length > 1) {
    onProgress("Writing the appearance");
    const { text, json } = await ask(`${MERGE}\n\n${looks.join("\n\n---\n\n")}`, MERGE_SCHEMA);
    appearance = readLooks(json) || text;
  }
  store.replaceAppearance(characterId, currentAppearance, appearance);
  for (const photo of alsoLook) await look(photo);
  // The writing model is needed next, and both rarely fit on one card.
  await unloadModels([settings]);
  return result;
}
