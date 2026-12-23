import { fromThisApp, isLocalHost } from "@/lib/guard";
import { lineStream } from "@/lib/lines";
import { closeOllama, modelStatus, type PullEvent, pullModel, unloadModels } from "@/lib/ollama";
import { getSettings } from "@/lib/store";

export type DownloadEvent = { pull: PullEvent } | { done: true } | { error: string };

export async function GET(request: Request) {
  if (!isLocalHost(request)) return new Response("Forbidden", { status: 403 });
  const role = new URL(request.url).searchParams.get("role") === "vision" ? "vision" : "writing";
  return Response.json(await modelStatus(getSettings()[role]), { headers: { "Cache-Control": "no-store" } });
}

/** Frees the graphics memory. With ?closing it ends Ollama as well. */
export async function DELETE(request: Request) {
  if (!fromThisApp(request)) return new Response("Forbidden", { status: 403 });
  const { writing, vision } = getSettings();
  const closing = new URL(request.url).searchParams.has("closing");
  await (closing ? closeOllama : unloadModels)([writing, vision]);
  return new Response(null, { status: 204 });
}

/** Downloads one of the models named in Settings. */
export async function POST(request: Request) {
  if (!fromThisApp(request)) return new Response("Forbidden", { status: 403 });
  const { role, model } = await request.json();
  const settings = getSettings()[role === "vision" ? "vision" : "writing"];
  if (settings.service !== "ollama" || ![settings.model, settings.fallback].includes(model)) {
    return new Response("Not a model from Settings", { status: 400 });
  }
  return lineStream<DownloadEvent>(async (send, signal) => {
    try {
      for await (const pull of pullModel(settings, model, signal)) send({ pull });
      send({ done: true });
    } catch (error) {
      send({ error: error instanceof Error ? error.message : "The download failed." });
    }
  });
}
