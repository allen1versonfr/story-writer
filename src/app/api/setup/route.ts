import { fromThisApp, isLocalHost } from "@/lib/guard";
import { setupState, startSetup, stopSetup } from "@/lib/setup";

export async function GET(request: Request) {
  if (!isLocalHost(request)) return new Response("Forbidden", { status: 403 });
  return Response.json(await setupState(), { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  if (!fromThisApp(request)) return new Response("Forbidden", { status: 403 });
  startSetup();
  return new Response(null, { status: 204 });
}

export async function DELETE(request: Request) {
  if (!fromThisApp(request)) return new Response("Forbidden", { status: 403 });
  stopSetup();
  return new Response(null, { status: 204 });
}
