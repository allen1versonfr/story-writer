import { fromThisApp, isLocalHost } from "@/lib/guard";
import { importState, startImport, stopImport } from "@/lib/photo-import";

const state = () => Response.json(importState(), { headers: { "Cache-Control": "no-store" } });

export const GET = (request: Request) => (isLocalHost(request) ? state() : new Response("Forbidden", { status: 403 }));

export async function POST(request: Request) {
  if (!fromThisApp(request)) return new Response("Forbidden", { status: 403 });
  const { link, characterId } = await request.json();
  try {
    startImport(String(link), typeof characterId === "number" ? characterId : null);
    return state();
  } catch (error) {
    return Response.json({ error: (error as Error).message }, { status: 409 });
  }
}

export async function DELETE(request: Request) {
  if (!fromThisApp(request)) return new Response("Forbidden", { status: 403 });
  stopImport();
  return new Response(null, { status: 204 });
}
