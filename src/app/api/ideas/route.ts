import { suggestIdeas } from "@/lib/generate";
import { fromThisApp } from "@/lib/guard";

/** Suggests what could happen next. Nothing is added to the chat: the page puts the chosen one in the message box. */
export async function POST(request: Request) {
  if (!fromThisApp(request)) return new Response("Forbidden", { status: 403 });
  const { chatId, seen } = await request.json();
  try {
    const ideas = await suggestIdeas(Number(chatId), Array.isArray(seen) ? seen.map(String).slice(-9) : [], request.signal);
    return Response.json({ ideas });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "No ideas came back." }, { status: 400 });
  }
}
