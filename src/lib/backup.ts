import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { copyFile } from "node:fs/promises";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import * as store from "./store.ts";
import type { BackupState } from "./types.ts";

const KEEP = 10;
const DAY = 24 * 3600_000;
const NAME = /^stories-(\d{4}-\d{2}-\d{2})-(\d{2})(\d{2})(\d{2})\.db$/;
const PHOTO = /^[0-9a-f]{64}\.(jpeg|png|webp|gif|mp4)$/;

// Next.js can load this module more than once, so the backup in progress lives on globalThis.
const shared = globalThis as typeof globalThis & { storyBackup?: Promise<unknown> };

/** A folder of our own, so clearing out old backups can never touch anything else. */
function home(): string {
  const { folder } = store.getBackupPlan();
  return folder ? path.join(folder, "Story Writer backups") : path.join(store.dataDir(), "backups");
}

const listed = () => (existsSync(home()) ? readdirSync(home()).filter((name) => NAME.test(name)).sort().reverse() : []);

const madeAt = (name: string) => {
  const [, day, hour, minute, second] = NAME.exec(name)!;
  return new Date(`${day}T${hour}:${minute}:${second}`).getTime();
};

function read<T>(file: string, work: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return work(db);
  } finally {
    db.close();
  }
}

const photosIn = (db: DatabaseSync) =>
  db.prepare("SELECT character_id AS owner, file FROM photos").all().map(({ owner, file }) => path.join(String(owner), String(file)));

export function backupState(): BackupState {
  const { folder, error } = store.getBackupPlan();
  const backups = listed().map((name) => {
    try {
      return { name, at: madeAt(name), chats: read(path.join(home(), name), (db) => Number(db.prepare("SELECT count(*) AS n FROM stories").get()!.n)) };
    } catch {
      return { name, at: madeAt(name), chats: null };
    }
  });
  return { folder, home: home(), error, backups };
}

/** One backup or restore at a time. */
function alone<T>(work: () => Promise<T>): Promise<T> {
  const mine = (shared.storyBackup ?? Promise.resolve()).then(work);
  shared.storyBackup = mine.catch(() => {});
  return mine;
}

async function copyPhotos(files: string[], from: string, to: string) {
  for (const file of files) {
    const target = path.join(to, file);
    if (existsSync(target) || !existsSync(path.join(from, file))) continue;
    mkdirSync(path.dirname(target), { recursive: true });
    await copyFile(path.join(from, file), `${target}.part`);
    renameSync(`${target}.part`, target);
  }
}

/** Keeps the newest backups, and only the photos that one of them uses. */
function clearOld() {
  const names = listed();
  for (const name of names.slice(KEEP)) rmSync(path.join(home(), name), { force: true });
  const used = new Set(names.slice(0, KEEP).flatMap((name) => read(path.join(home(), name), photosIn)));
  const root = path.join(home(), "photos");
  if (!existsSync(root)) return;
  for (const owner of readdirSync(root)) {
    for (const file of readdirSync(path.join(root, owner))) {
      if (PHOTO.test(file) && !used.has(path.join(owner, file))) rmSync(path.join(root, owner, file), { force: true });
    }
  }
}

async function make(clear: boolean) {
  const { folder } = store.getBackupPlan();
  if (folder && !existsSync(folder)) throw new Error(`The backup folder ${folder} can't be found. If it's on another drive, plug that in.`);
  mkdirSync(home(), { recursive: true });
  const now = new Date();
  const two = (n: number) => String(n).padStart(2, "0");
  const stamp = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
  const file = path.join(home(), `stories-${stamp}.db`);
  const draft = `${file}.part`;
  rmSync(draft, { force: true });
  store.copyDatabase(draft);
  await copyPhotos(read(draft, photosIn), path.join(store.dataDir(), "photos"), path.join(home(), "photos"));
  // Only a finished backup gets its real name.
  renameSync(draft, file);
  if (clear) clearOld();
}

export const backUp = () =>
  alone(async () => {
    try {
      await make(true);
      store.saveBackupPlan({ ...store.getBackupPlan(), error: "" });
    } catch (error) {
      store.saveBackupPlan({ ...store.getBackupPlan(), error: (error as Error).message });
      throw error;
    }
  });

/** Backs up if the newest backup is a day old. */
export async function backUpDaily() {
  const newest = listed()[0];
  if (!newest || Date.now() - madeAt(newest) >= DAY) await backUp();
}

export async function useFolder(folder: string) {
  const chosen = folder.trim().replace(/^"|"$/g, "");
  if (chosen && (!path.isAbsolute(chosen) || !existsSync(chosen) || !statSync(chosen).isDirectory())) {
    throw new Error("That folder doesn't exist. Paste its full path, such as D:\\Backups.");
  }
  store.saveBackupPlan({ folder: chosen, error: "" });
  await backUp();
}

/** Puts a backup in place of everything now in the app, after saving that as a backup of its own. */
export const restore = (name: string) =>
  alone(async () => {
    const file = path.join(home(), name);
    if (!NAME.test(name) || !existsSync(file)) throw new Error("That backup is gone.");
    const photos = read(file, (db) => {
      if (db.prepare("PRAGMA integrity_check").get()!.integrity_check !== "ok") throw new Error("That backup is damaged. Nothing was changed.");
      return photosIn(db);
    });
    await make(false);
    await copyPhotos(photos, path.join(home(), "photos"), path.join(store.dataDir(), "photos"));
    const next = path.join(store.dataDir(), "stories.db.new");
    await copyFile(file, next);
    store.replaceDatabase(next);
  });
