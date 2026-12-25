import { execFile } from "node:child_process";
import { freemem } from "node:os";
import { loadedModels, modelSizes, modelStatus, same } from "./ollama.ts";
import { DEFAULT_MODELS, DOWNLOAD_GB, shortName, WRITING_PRESETS } from "./models.ts";
import type { ModelSettings } from "./types.ts";

/** In bytes. card is null when Windows doesn't say. */
export type Free = { ram: number; card: number | null };

const GB = 2 ** 30;
/** Below this, loading a model made other programs stall, a stream recording among them. */
const RAM_NEEDED = 2 * GB;
/** What the model remembers of a chat, measured on Rocinante with the compression in ollama-program.ts. */
const BYTES_PER_TOKEN = 90_000;

const size = (bytes: number) => `${(bytes / GB).toFixed(1)} GB`;

export type Fit = { ok: boolean; label: string; warning: string };

/** Whether a model can be loaded without slowing everything else down. */
export function judge(model: string, fileBytes: number, context: number, free: Free): Fit {
  const needs = fileBytes + context * BYTES_PER_TOKEN;
  if (fileBytes > 0 && free.card !== null && needs > free.card) {
    const short = `about ${size(needs)} of graphics memory, and ${size(free.card)} is free`;
    return {
      ok: false,
      label: `Too big right now: it needs ${short}.`,
      warning: `${shortName(model)} needs ${short}. The rest would go in normal RAM, where ${size(free.ram)} is free. Replies would be much slower, and so could everything else on the computer.`,
    };
  }
  if (free.ram < RAM_NEEDED) {
    return {
      ok: false,
      label: `Only ${size(free.ram)} of RAM is free, so loading it could slow your computer down.`,
      warning: `Only ${size(free.ram)} of RAM is free. Loading ${shortName(model)} now could slow the computer down or interrupt something like a recording.`,
    };
  }
  return { ok: true, label: free.card === null || fileBytes === 0 ? "" : "Fits your computer right now.", warning: "" };
}

// The names filter leaves out cards that were taken out of the computer but are still in the registry.
const CARD_SCRIPT = `
$names = (Get-CimInstance Win32_VideoController).Name
$total = Get-ChildItem 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}' -EA SilentlyContinue |
  ForEach-Object { Get-ItemProperty $_.PSPath -EA SilentlyContinue } | Where-Object { $names -contains $_.DriverDesc } |
  ForEach-Object { $_.'HardwareInformation.qwMemorySize' } | Measure-Object -Maximum
$used = (Get-Counter '\\GPU Adapter Memory(*)\\Dedicated Usage').CounterSamples | Measure-Object CookedValue -Maximum
"$([int64]$total.Maximum) $([int64]$used.Maximum)"`;

/** Free graphics memory from the script's "total used", or null if either is missing. */
export function readCard(output: string): number | null {
  const [, total, used] = /^(\d+) (\d+)$/.exec(output.trim()) ?? [];
  return Number(total) > 0 && Number(used) > 0 ? Math.max(0, Number(total) - Number(used)) : null;
}

const askCard = () =>
  new Promise<number | null>((resolve) => {
    if (process.platform !== "win32") return resolve(null);
    execFile("powershell", ["-NoProfile", "-NonInteractive", "-Command", CARD_SCRIPT], { windowsHide: true, timeout: 8000 }, (error, output) =>
      resolve(error ? null : readCard(output)),
    );
  });

const isHere = (settings: ModelSettings) =>
  settings.service === "ollama" && ["127.0.0.1", "localhost"].includes(new URL(settings.baseUrl).hostname);

/** Free memory, counting what Ollama's models take on the card: it makes room by unloading them. */
async function freeMemory(loaded: { vram: number }[]): Promise<Free> {
  const card = await askCard();
  return { ram: freemem(), card: card === null ? null : card + loaded.reduce((sum, { vram }) => sum + vram, 0) };
}

/** Why loading the model for a request now is a bad idea, or "" when it's fine, already loaded, or not on this computer. */
export async function loadWarning(settings: ModelSettings): Promise<string> {
  if (!isHere(settings)) return "";
  const { active } = await modelStatus(settings);
  if (!active) return "";
  const loaded = await loadedModels(settings.baseUrl);
  if (loaded.some(({ name }) => same(name, active))) return "";
  const [sizes, free] = await Promise.all([modelSizes(settings.baseUrl), freeMemory(loaded)]);
  const bytes = sizes?.find(({ name }) => same(name, active))?.bytes ?? 0;
  return judge(active, bytes, settings.context, free).warning;
}

/** What Settings says beside each writing model. */
export async function presetLabels(settings: ModelSettings): Promise<Record<string, string>> {
  // Choosing one goes back to Ollama on this computer, whatever is in use now.
  const { baseUrl } = isHere(settings) ? settings : DEFAULT_MODELS.writing;
  const [loaded, sizes] = await Promise.all([loadedModels(baseUrl), modelSizes(baseUrl)]);
  const free = await freeMemory(loaded);
  return Object.fromEntries(
    WRITING_PRESETS.map(({ model }) => {
      if (loaded.some(({ name }) => same(name, model))) return [model, "Loaded right now."];
      const bytes = sizes?.find(({ name }) => same(name, model))?.bytes || DOWNLOAD_GB[model] * 1e9;
      const context = settings.model === model ? settings.context : DEFAULT_MODELS.writing.context;
      return [model, judge(model, bytes, context, free).label];
    }),
  );
}
