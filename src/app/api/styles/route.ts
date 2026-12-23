import { fromThisApp, isLocalHost } from "@/lib/guard";
import { learnStyle, stopLearning, styleState } from "@/lib/learn-style";

export const dynamic = "force-dynamic";

/** About 500,000 words. */
const LONGEST = 3_000_000;

const answer = (error = "") => Response.json({ ...styleState(), ...(error && { error }) }, { headers: { "Cache-Control": "no-store" } });

export function GET(request: Request) {
  if (!isLocalHost(request)) return new Response("Forbidden", { status: 403 });
  return answer();
}

export async function POST(request: Request) {
  if (!fromThisApp(request)) return new Response("Forbidden", { status: 403 });
  const { name, stories, styleId, stop } = await request.json();
  if (stop === true) {
    stopLearning();
    return answer();
  }
  try {
    const text = String(stories ?? "");
    if (text.length > LONGEST) throw new Error("That's too much at once. Add at most about 500,000 words.");
    learnStyle(String(name ?? "").trim().slice(0, 200) || "My style", text, Number(styleId) || null);
    return answer();
  } catch (error) {
    return answer((error as Error).message);
  }
}
