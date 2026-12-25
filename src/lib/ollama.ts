import { endOllama, wakeOllama } from "./ollama-program.ts";
import type { ModelSettings, ModelStatus } from "./types.ts";

// Every model used since the app opened, so one that was swapped out in Settings still counts as ours when closing.
const shared = globalThis as typeof globalThis & { storyModels?: Set<string> };
const used = (shared.storyModels ??= new Set());

const NOT_RUNNING = "Ollama isn't running.";

export const same = (a: string, b: string) => {
  const full = (name: string) => (/:[^/]+$/.test(name) ? name : `${name}:latest`).toLowerCase();
  return full(a) === full(b);
};

export const modelSizes = (baseUrl: string): Promise<{ name: string; bytes: number }[] | null> =>
  fetch(`${baseUrl}/api/tags`, { signal: AbortSignal.timeout(4000) })
    .then((response) => response.json())
    .then(({ models }) => models.map(({ name, size = 0 }: { name: string; size?: number }) => ({ name, bytes: size })))
    .catch(() => null);

const installedModels = async (baseUrl: string) => (await modelSizes(baseUrl))?.map(({ name }) => name) ?? null;

export async function modelStatus(settings: ModelSettings): Promise<ModelStatus> {
  if (settings.service !== "ollama") {
    const noKey = settings.service === "online" && !settings.apiKey;
    return {
      active: noKey ? null : settings.model,
      running: true,
      problem: noKey ? "No API key saved yet." : "",
      installed: [],
      missing: [],
    };
  }
  let installed = await installedModels(settings.baseUrl);
  if (!installed) {
    await wakeOllama(settings.baseUrl);
    installed = await installedModels(settings.baseUrl);
  }
  if (!installed) return { active: null, running: false, problem: NOT_RUNNING, installed: [], missing: [] };
  const have = installed;
  const wanted = [settings.model, settings.fallback].filter(Boolean);
  const active = wanted.find((name) => have.some((other) => same(other, name))) ?? null;
  return {
    active,
    running: true,
    problem: active ? "" : "The model isn't installed yet.",
    installed,
    missing: wanted.filter((name) => !have.some((other) => same(other, name))),
  };
}

/** The settings with the model that is really going to answer, or an explanation of why none can. */
export async function readyModel(settings: ModelSettings): Promise<ModelSettings> {
  const { active, problem } = await modelStatus(settings);
  if (!active) throw new Error(`${problem}${problem === NOT_RUNNING ? "" : " Open Settings to fix that."}`);
  if (settings.service === "ollama") used.add(active);
  return { ...settings, model: active };
}

/** The models Ollama has ready, with the bytes each takes on the graphics card. */
export const loadedModels = (baseUrl: string): Promise<{ name: string; vram: number }[]> =>
  fetch(`${baseUrl}/api/ps`, { signal: AbortSignal.timeout(2000) })
    .then((response) => response.json())
    .then(({ models }) => models.map(({ name, size_vram = 0 }: { name: string; size_vram?: number }) => ({ name, vram: size_vram })))
    .catch(() => []);

/** For closing the app: ends Ollama, or only frees this app's models when another program is using Ollama too. */
export async function closeOllama(all: ModelSettings[]) {
  const local = all.filter((settings) => settings.service === "ollama");
  const ours = [...used, ...local.flatMap(({ model, fallback }) => [model, fallback])].filter(Boolean);
  for (const baseUrl of new Set(local.map((settings) => settings.baseUrl))) {
    const others = (await loadedModels(baseUrl)).filter(({ name }) => !ours.some((own) => same(own, name)));
    if (others.length === 0) await endOllama(baseUrl);
  }
  await unloadModels(all);
}

/** Makes Ollama give back the graphics memory now instead of after its five minutes. Leaves other programs' models alone. */
export async function unloadModels(all: ModelSettings[]) {
  for (const { service, baseUrl, model, fallback } of all) {
    if (service !== "ollama") continue;
    // Asks what is loaded first, so this never starts a model just to stop it.
    const loaded = await loadedModels(baseUrl);
    for (const { name } of loaded.filter(({ name }) => [model, fallback].some((ours) => ours && same(ours, name)))) {
      await fetch(`${baseUrl}/api/generate`, {
        method: "POST",
        signal: AbortSignal.timeout(5000),
        body: JSON.stringify({ model: name, keep_alive: 0, stream: false }),
      }).catch(() => {});
    }
  }
}

export type PullEvent = { status: string; done?: number; total?: number };

export async function* pullModel(settings: ModelSettings, model: string, signal: AbortSignal): AsyncGenerator<PullEvent> {
  const response = await fetch(`${settings.baseUrl}/api/pull`, {
    method: "POST",
    signal,
    body: JSON.stringify({ model, stream: true }),
  }).catch(() => {
    throw new Error(NOT_RUNNING);
  });
  for await (const event of jsonLines(response)) {
    if (event.error) throw new Error(`The download failed: ${event.error}`);
    yield { status: String(event.status ?? ""), done: event.completed, total: event.total };
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- whatever the service sends
export async function* jsonLines(response: Response): AsyncGenerator<any> {
  let buffer = "";
  for await (const chunk of response.body!.pipeThrough(new TextDecoderStream())) {
    buffer += chunk;
    const lines = buffer.split("\n");
    buffer = lines.pop()!;
    for (const line of lines) if (line.trim()) yield JSON.parse(line);
  }
  if (buffer.trim()) yield JSON.parse(buffer);
}
