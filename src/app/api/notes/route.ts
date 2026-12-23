import { isLocalHost } from "@/lib/guard";
import { isNoting } from "@/lib/memory";

export const dynamic = "force-dynamic";

/** Whether a chat's story notes are being written. */
export function GET(request: Request) {
  if (!isLocalHost(request)) return new Response("Forbidden", { status: 403 });
  const chat = Number(new URL(request.url).searchParams.get("chat"));
  return Response.json({ writing: isNoting(chat) }, { headers: { "Cache-Control": "no-store" } });
}
