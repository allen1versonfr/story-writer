import { isLocalHost } from "@/lib/guard";
import { loadWarning, presetLabels } from "@/lib/room";
import { getSettings } from "@/lib/store";

export type MemoryAnswer = { warning: string } | { labels: Record<string, string> };

/** With a role, whether loading its model now would strain the computer. Without one, how each writing model fits. */
export async function GET(request: Request) {
  if (!isLocalHost(request)) return new Response("Forbidden", { status: 403 });
  const role = new URL(request.url).searchParams.get("role");
  const { writing, vision } = getSettings();
  const answer: MemoryAnswer = role ? { warning: await loadWarning(role === "vision" ? vision : writing) } : { labels: await presetLabels(writing) };
  return Response.json(answer, { headers: { "Cache-Control": "no-store" } });
}
