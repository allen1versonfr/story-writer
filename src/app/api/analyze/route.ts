import { fromThisApp } from "@/lib/guard";
import { labelTheRest, stopLabels } from "@/lib/labels";
import { lineStream } from "@/lib/lines";
import { type Analysis, analyzePhotos } from "@/lib/photos";

export type AnalyzeEvent = { progress: string } | { done: Analysis } | { error: string };

export async function POST(request: Request) {
  if (!fromThisApp(request)) return new Response("Forbidden", { status: 403 });
  const { characterId, photoIds, appearance, again } = await request.json();
  // It labels what it looks at, and the rest is picked up again afterwards.
  stopLabels();
  return lineStream<AnalyzeEvent>(async (send, signal) => {
    try {
      const progress = (message: string) => send({ progress: message });
      const done = await analyzePhotos(Number(characterId), photoIds, String(appearance), progress, signal, again === true);
      labelTheRest(Number(characterId));
      send({ done });
    } catch (error) {
      send({ error: error instanceof Error ? error.message : "The analysis failed." });
    }
  });
}
