import { rewritePassage } from "@/lib/generate";
import { fromThisApp } from "@/lib/guard";

/** Rewrites the selected part of a reply. Nothing is saved: the page puts the answer in its text box. */
export async function POST(request: Request) {
  if (!fromThisApp(request)) return new Response("Forbidden", { status: 403 });
  const { partId, text, start, end, wish } = await request.json();
  try {
    const passage = await rewritePassage(Number(partId), String(text), Number(start), Number(end), String(wish), request.signal);
    return Response.json({ passage });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Rewriting failed." }, { status: 400 });
  }
}
