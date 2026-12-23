import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { statfs } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { DOWNLOAD_GB, shortName } from "./models.ts";
import { modelStatus, pullModel } from "./ollama.ts";
import { ollamaProgram } from "./ollama-program.ts";
import { getSettings } from "./store.ts";
import type { ModelSettings, SetupState } from "./types.ts";

type Job = { text: string; share?: number; error: string; running: boolean; abort: AbortController };
// Next.js can load this module more than once, so the job lives on globalThis.
const shared = globalThis as typeof globalThis & { storySetup?: Job };

async function missing(): Promise<{ settings: ModelSettings; model: string }[]> {
  const { writing, vision } = getSettings();
  const found: { settings: ModelSettings; model: string }[] = [];
  for (const settings of [writing, vision]) {
    if (settings.service !== "ollama" || found.some((other) => other.model === settings.model)) continue;
    if (!(await modelStatus(settings)).active) found.push({ settings, model: settings.model });
  }
  return found;
}

export async function setupState(): Promise<SetupState> {
  const job = shared.storySetup;
  // While downloading, don't ask Ollama for its models on every progress check.
  const needs = job?.running ? [] : await missing();
  return {
    running: job?.running ?? false,
    text: job?.text ?? "",
    share: job?.share,
    error: job?.error ?? "",
    needs: needs.map(({ model }) => ({ name: shortName(model), gb: DOWNLOAD_GB[model] ?? null })),
  };
}

function installOllama(signal: AbortSignal): Promise<void> {
  if (process.platform !== "win32") throw new Error("Install Ollama from ollama.com, then press the button again.");
  return new Promise((resolve, reject) => {
    // winget ships with Windows and checks the installer against its published hash.
    const args = ["install", "--id", "Ollama.Ollama", "-e", "--silent", "--source", "winget"];
    const agree = ["--accept-package-agreements", "--accept-source-agreements", "--disable-interactivity"];
    const winget = spawn("winget", [...args, ...agree], { windowsHide: true, stdio: "ignore", signal });
    const failed = () => reject(new Error("Ollama couldn't be installed. Install it from ollama.com, then press the button again."));
    winget.once("error", failed);
    winget.once("exit", () => (existsSync(ollamaProgram()) ? resolve() : failed()));
  });
}

async function work(job: Job) {
  const { writing, vision } = getSettings();
  const local = [writing, vision].find((s) => s.service === "ollama" && /^http:\/\/(127\.0\.0\.1|localhost):11434$/.test(s.baseUrl));
  if (local && !(await modelStatus(local)).running && !existsSync(ollamaProgram())) {
    job.text = "Installing Ollama, which runs the models";
    await installOllama(job.abort.signal);
  }
  const todo = await missing();
  const needed = todo.reduce((sum, { model }) => sum + (DOWNLOAD_GB[model] ?? 0), 0);
  const models = process.env.OLLAMA_MODELS || homedir();
  const disk = await statfs(path.parse(/* turbopackIgnore: true */ models).root).catch(() => null);
  const freeGb = disk ? (disk.bavail * disk.bsize) / 1e9 : Infinity;
  if (local && freeGb < needed + 5) {
    throw new Error(`The models need about ${Math.ceil(needed + 5)} GB free, and this drive has ${Math.floor(freeGb)} GB.`);
  }
  for (const [i, { settings, model }] of todo.entries()) {
    const status = await modelStatus(settings);
    if (!status.running) throw new Error(status.problem);
    const name = `${shortName(model)} (${i + 1} of ${todo.length})`;
    job.text = `Downloading ${name}`;
    job.share = undefined;
    for await (const { done = 0, total } of pullModel(settings, model, job.abort.signal)) {
      // Small files such as the license come after the model itself, so ignore their progress.
      if (!total || total < 5e8) continue;
      job.share = done / total;
      job.text = `Downloading ${name}: ${(done / 1e9).toFixed(1)} of ${(total / 1e9).toFixed(1)} GB`;
    }
  }
}

/** Installs whatever is missing. Runs in the background, so changing page doesn't interrupt it. */
export function startSetup() {
  if (shared.storySetup?.running) return;
  const job: Job = { text: "Getting ready", error: "", running: true, abort: new AbortController() };
  shared.storySetup = job;
  work(job)
    .catch((error: Error) => {
      job.error = job.abort.signal.aborted ? "Paused. Press the button to carry on where it stopped." : error.message;
    })
    .finally(() => {
      job.running = false;
      job.text = "";
      job.share = undefined;
    });
}

export const isInstalling = () => shared.storySetup?.running ?? false;
export const stopSetup = () => shared.storySetup?.abort.abort();
