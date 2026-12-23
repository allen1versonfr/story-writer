import { isWriting } from "@/lib/generate";
import { fromThisApp, isLocalHost } from "@/lib/guard";
import { PHONE_HEADER } from "@/lib/phone";
import { isImporting } from "@/lib/photo-import";
import { isInstalling } from "@/lib/setup";
import { checkForUpdate, checksItself, installUpdate, setChecksItself, updateState } from "@/lib/update";

export const dynamic = "force-dynamic";

const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
// Installing closes the app on the computer, so it is only offered there. Phones get nothing to show.
const onPhone = (request: Request) => request.headers.has(PHONE_HEADER);

export function GET(request: Request) {
  if (!isLocalHost(request)) return new Response("Forbidden", { status: 403 });
  return answer(onPhone(request) ? null : updateState());
}

/** "routine" checks come from the desktop shell and respect the owner's choice. */
export async function POST(request: Request) {
  if (!fromThisApp(request) || onPhone(request)) return new Response("Forbidden", { status: 403 });
  const { action, auto } = await request.json();
  if (action === "auto") setChecksItself(auto === true);
  else if (action === "check") await checkForUpdate();
  else if (action === "routine" && checksItself()) await checkForUpdate();
  else if (action === "install") {
    const problem = installUpdate(() => isWriting() || isImporting() || isInstalling()).then(() => "", (error: Error) => error.message);
    // Downloading takes a while, so only problems that show at once are answered here. The page follows the rest.
    const early = await Promise.race([problem, new Promise<string>((resolve) => setTimeout(resolve, 100, ""))]);
    if (early) return answer({ error: early }, 409);
  }
  return answer(updateState());
}
