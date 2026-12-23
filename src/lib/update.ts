import { createHash } from "node:crypto";
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { backUp } from "./backup.ts";
import { dataDir } from "./store.ts";
import type { UpdateState } from "./types.ts";

/*
 * Updates from GitHub Releases, the same way ClipRadar and CleanSweep do it: the newest release's tag (vX.Y.Z) is compared
 * with the running version. The installer is downloaded, checked against GitHub's checksum and run silently. It replaces
 * the app and opens it again. The desktop shell asks for a check soon after opening and every six hours.
 * STORY_UPDATE_API replaces the address in tests.
 */
const REPO = "allen1versonfr/story-writer";
const PAGE = `https://github.com/${REPO}/releases/latest`;
const SETUP = "Story-Writer-Setup.exe";
const api = () => process.env.STORY_UPDATE_API || `https://api.github.com/repos/${REPO}/releases/latest`;

type Asset = { name: string; size: number; digest?: string | null; browser_download_url: string };
type Release = { tag_name?: string; body?: string | null; html_url?: string; assets?: Asset[] };
type Shared = Omit<UpdateState, "current" | "auto" | "canInstall"> & { asset: Asset | null };

// Next.js can load this module more than once, so the state lives on globalThis.
const shared = globalThis as typeof globalThis & { storyUpdate?: Shared };
const state = (): Shared =>
  (shared.storyUpdate ??= { step: "idle", available: false, latest: "", notes: "", page: PAGE, size: 0, progress: 0, checked: 0, error: "", asset: null });

const current = () => process.env.STORY_VERSION ?? "";
/** The shell sets this for a copy that Setup installed. Only such a copy can be replaced. */
const installed = () => process.env.STORY_INSTALLED === "1";
const prefs = () => path.join(dataDir(), "update.json");
const downloads = () => path.join(dataDir(), "updates");

const numbers = (version: string) => /^v?(\d+)\.(\d+)\.(\d+)/.exec(version.trim())?.slice(1).map(Number);

export function isNewer(a: string, b: string): boolean {
  const [x, y] = [numbers(a), numbers(b)];
  if (!x || !y) return false;
  const at = x.findIndex((n, i) => n !== y[i]);
  return at >= 0 && x[at] > y[at];
}

/** Release notes as plain text, without the part under a line, which is about downloading. */
export const plainNotes = (text: string) =>
  text.replaceAll("\r", "").split("\n---")[0].replace(/\*\*(.+?)\*\*/g, "$1").replace(/`([^`]+)`/g, "$1").replace(/^#+\s*/gm, "").trim();

export function checksItself(): boolean {
  try {
    return JSON.parse(readFileSync(prefs(), "utf8")).auto !== false;
  } catch {
    return true;
  }
}

export function setChecksItself(auto: boolean) {
  mkdirSync(dataDir(), { recursive: true });
  writeFileSync(prefs(), JSON.stringify({ auto }));
}

export function updateState(): UpdateState {
  const { asset, ...rest } = state();
  return { ...rest, current: current(), auto: checksItself(), canInstall: installed() && asset !== null };
}

const busy = () => ["checking", "downloading", "installing"].includes(state().step);

const ask = (url: string, accept: string, signal?: AbortSignal) =>
  fetch(url, { cache: "no-store", signal, headers: { Accept: accept, "User-Agent": `StoryWriter/${current()}` } });

/** Asks GitHub for the newest release. Problems end up in the state. */
export async function checkForUpdate() {
  if (busy()) return;
  const now = state();
  Object.assign(now, { step: "checking", error: "" });
  try {
    const response = await ask(api(), "application/vnd.github+json", AbortSignal.timeout(15_000));
    if (response.status === 404) throw new Error("There are no releases on GitHub yet.");
    if (response.status === 403 || response.status === 429) throw new Error("GitHub is limiting update checks right now. Try again in an hour.");
    if (!response.ok) throw new Error(`Couldn't check for updates. GitHub answered ${response.status}.`);
    const release = (await response.json()) as Release;
    const tag = release.tag_name ?? "";
    if (!numbers(tag)) throw new Error("The newest release on GitHub has no version number, so it was skipped.");
    const asset = release.assets?.find((one) => one.name === SETUP) ?? null;
    Object.assign(now, {
      asset,
      available: isNewer(tag, current()),
      latest: tag.replace(/^v/, ""),
      notes: plainNotes(release.body ?? ""),
      page: release.html_url?.startsWith("https://github.com/") ? release.html_url : PAGE,
      size: asset?.size ?? 0,
    });
  } catch (error) {
    const known = error instanceof Error && /GitHub/.test(error.message);
    now.error = known ? (error as Error).message : "Couldn't reach GitHub to check for updates. Check your internet connection.";
  }
  now.checked = Date.now();
  now.step = "idle";
}

/** Fetches the installer, unless it is already here, and compares it with GitHub's checksum. */
async function download(): Promise<string> {
  const now = state();
  const { asset, latest } = now;
  const expected = /^sha256:([0-9a-f]{64})$/i.exec(asset?.digest ?? "")?.[1].toLowerCase();
  if (!asset || !expected) throw new Error("GitHub gave no checksum for this update, so it wasn't downloaded. Get it from GitHub instead.");
  if (!process.env.STORY_UPDATE_API && !asset.browser_download_url.startsWith(`https://github.com/${REPO}/releases/download/`)) {
    throw new Error("The update isn't in Story Writer's own GitHub releases, so it wasn't downloaded.");
  }
  const file = path.join(downloads(), `Story-Writer-Setup-${latest}.exe`);
  if (existsSync(file) && createHash("sha256").update(readFileSync(file)).digest("hex") === expected) return file;
  rmSync(downloads(), { recursive: true, force: true });
  mkdirSync(downloads(), { recursive: true });
  const part = `${file}.part`;
  const hash = createHash("sha256");
  let got = 0;
  try {
    const response = await ask(asset.browser_download_url, "application/octet-stream");
    if (!response.ok || !response.body) throw new Error();
    const body = response.body;
    const measured = async function* () {
      for await (const chunk of body as unknown as AsyncIterable<Uint8Array>) {
        got += chunk.length;
        if (got > asset.size) throw new Error();
        hash.update(chunk);
        now.progress = got / asset.size;
        yield chunk;
      }
    };
    await pipeline(Readable.from(measured()), createWriteStream(part));
  } catch {
    rmSync(part, { force: true });
    throw new Error("The download stopped. Check your internet connection and try again.");
  }
  if (got !== asset.size || hash.digest("hex") !== expected) {
    rmSync(part, { force: true });
    throw new Error("The download didn't match GitHub's checksum, so it was deleted. Try again.");
  }
  renameSync(part, file);
  return file;
}

type Shell = { postMessage: (message: { install: string }) => void };

/** Downloads the update, backs up, then hands the installer to the desktop shell, which closes the app and runs it. */
export async function installUpdate(isBusy: () => boolean) {
  const shell = (process as unknown as { parentPort?: Shell }).parentPort;
  const now = state();
  if (busy()) return;
  if (!now.available || !installed() || !shell) throw new Error("This copy of Story Writer can't update itself.");
  const wait = () => {
    if (isBusy()) throw new Error("Story Writer is still working on something. Wait for it to finish, then update.");
  };
  wait();
  Object.assign(now, { step: "downloading", progress: 0, error: "" });
  try {
    const file = await download();
    // A reply may have been started meanwhile. The download is kept for the next try.
    wait();
    now.step = "installing";
    await backUp();
    wait();
    shell.postMessage({ install: file });
  } catch (error) {
    Object.assign(now, { step: "idle", error: (error as Error).message });
  }
}
