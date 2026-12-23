import { isLocalHost } from "@/lib/guard";
import { searchChats } from "@/lib/store";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  if (!isLocalHost(request)) return new Response("Forbidden", { status: 403 });
  const words = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 100);
  return Response.json({ found: words.length < 2 ? [] : searchChats(words) }, { headers: { "Cache-Control": "no-store" } });
}
