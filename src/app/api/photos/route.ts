import { fromThisApp } from "@/lib/guard";
import { LARGEST_VIDEO } from "@/lib/media";
import { addFile } from "@/lib/photos";

const BEAT_MS = 10_000;

/** Adds one photo or video. Always answers 200 with { added, video } or { error }, because converting starts after the answer does. */
export async function POST(request: Request) {
  if (!fromThisApp(request)) return new Response("Forbidden", { status: 403 });
  if (Number(request.headers.get("content-length")) > LARGEST_VIDEO) return Response.json({ error: "Larger than 400 MB." });
  const params = new URL(request.url).searchParams;
  const body = request.body;
  if (!body) return Response.json({ error: "The file is empty." });
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream({
      async start(controller) {
        // Spaces before JSON mean nothing, but keep a phone from giving up while a long video is converted.
        const beat = setInterval(() => request.signal.aborted || controller.enqueue(encoder.encode(" ")), BEAT_MS);
        const result = await addFile(Number(params.get("characterId")), params.get("name") ?? "", body, request.signal).catch(
          (error: Error) => ({ error: error.message }),
        );
        clearInterval(beat);
        if (request.signal.aborted) return;
        controller.enqueue(encoder.encode(JSON.stringify(result)));
        controller.close();
      },
    }),
    { headers: { "Content-Type": "application/json", "Cache-Control": "no-store, no-transform" } },
  );
}
