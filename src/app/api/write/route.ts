import { findPictures, findRun, isWriting, type LiveEvent, type Outcome, runReply, stopWriting } from "@/lib/generate";
import { isImporting } from "@/lib/photo-import";
import { isLearningStyle } from "@/lib/learn-style";
import { isInstalling } from "@/lib/setup";
import { fromThisApp, isLocalHost } from "@/lib/guard";
import { lineStream } from "@/lib/lines";

export type WriteEvent = LiveEvent | { done: Outcome } | { error: string };

/** With a chat, how far its reply has got. Without one, whether anything is going on, which the desktop app asks before closing. */
export function GET(request: Request) {
  if (!isLocalHost(request)) return new Response("Forbidden", { status: 403 });
  const { searchParams } = new URL(request.url);
  const chat = searchParams.get("chat");
  const answer = chat
    ? { run: findRun(Number(chat), searchParams.get("run") ?? undefined) }
    : { busy: isWriting() || isImporting() || isLearningStyle(), installing: isInstalling() };
  return Response.json(answer, { headers: { "Cache-Control": "no-store" } });
}

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!fromThisApp(request)) return new Response("Forbidden", { status: 403 });
  const body = await request.json();
  const words = Math.min(Math.max(Math.round(Number(body.words)) || 1000, 100), 8000);
  // The signal is unused on purpose: if the page closes, writing carries on and the part is saved for next time.
  return lineStream<WriteEvent>(async (send) => {
    const request = {
      storyId: Number(body.storyId),
      instruction: String(body.instruction ?? ""),
      words,
      replaces: body.replaces === undefined ? undefined : Number(body.replaces),
      feedback: String(body.feedback ?? "").trim().slice(0, 1000),
    };
    send(await runReply(String(body.run), request, send));
  });
}

/** Chooses photos for a part that is already written. */
export async function PUT(request: Request) {
  if (!fromThisApp(request)) return new Response("Forbidden", { status: 403 });
  try {
    return Response.json({ found: await findPictures(Number((await request.json()).partId)) });
  } catch (error) {
    return Response.json({ error: (error as Error).message }, { status: 502 });
  }
}

export async function DELETE(request: Request) {
  if (!fromThisApp(request)) return new Response("Forbidden", { status: 403 });
  stopWriting(Number((await request.json()).storyId));
  return new Response(null, { status: 204 });
}
