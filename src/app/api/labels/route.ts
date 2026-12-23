import { fromThisApp, isLocalHost } from "@/lib/guard";
import { labelState, startLabels, stopLabels } from "@/lib/labels";

const answer = (characterId: number, error = "") =>
  Response.json({ ...labelState(characterId), ...(error && { error }) }, { headers: { "Cache-Control": "no-store" } });

export function GET(request: Request) {
  if (!isLocalHost(request)) return new Response("Forbidden", { status: 403 });
  return answer(Number(new URL(request.url).searchParams.get("character")));
}

export async function POST(request: Request) {
  if (!fromThisApp(request)) return new Response("Forbidden", { status: 403 });
  const { characterId, stop } = await request.json();
  try {
    if (stop === true) stopLabels();
    else startLabels(Number(characterId));
    return answer(Number(characterId));
  } catch (error) {
    return answer(Number(characterId), (error as Error).message);
  }
}
