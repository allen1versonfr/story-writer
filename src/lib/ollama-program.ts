import { execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

/** Where Ollama's own installer puts it on Windows. */
export const ollamaProgram = () =>
  path.join(/* turbopackIgnore: true */ process.env.LOCALAPPDATA ?? "", "Programs", "Ollama", "ollama.exe");

const isOurs = (baseUrl: string) => /^http:\/\/(127\.0\.0\.1|localhost):11434$/.test(baseUrl) && existsSync(ollamaProgram());

/**
 * Keeps what a model remembers of a chat in half the space. With 16,384 tokens that freed 1.3 GB on the graphics card, at
 * the same speed. Someone who chose their own setting for Ollama keeps it.
 */
export const ollamaEnv = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => ({ ...env, OLLAMA_KV_CACHE_TYPE: env.OLLAMA_KV_CACHE_TYPE || "q8_0" });

let starting: Promise<void> | undefined;
// Next.js can load this module more than once, so whether the app is closing lives on globalThis.
const shared = globalThis as typeof globalThis & { storyClosing?: boolean };

/** Starts Ollama in the background if it's installed. Closing the app stops it again. */
export function wakeOllama(baseUrl: string): Promise<void> {
  if (shared.storyClosing || !isOurs(baseUrl)) return Promise.resolve();
  starting ??= (async () => {
    spawn(ollamaProgram(), ["serve"], { detached: true, windowsHide: true, stdio: "ignore", env: ollamaEnv(process.env) }).on("error", () => {}).unref();
    for (let tries = 0; tries < 40; tries++) {
      await new Promise((resolve) => setTimeout(resolve, 300));
      if (await fetch(`${baseUrl}/api/version`).then((r) => r.ok, () => false)) break;
    }
  })().finally(() => (starting = undefined));
  return starting;
}

/** Ends Ollama, its tray icon and the model it runs. A phone still asking for a reply can't start it again. */
export async function endOllama(baseUrl: string) {
  shared.storyClosing = true;
  if (process.platform !== "win32" || !isOurs(baseUrl)) return;
  // The tray program goes first, because it restarts the other one.
  for (const program of ["ollama app.exe", "ollama.exe"]) {
    await new Promise<void>((resolve) => execFile("taskkill", ["/F", "/T", "/IM", program], { windowsHide: true }, () => resolve()));
  }
}
