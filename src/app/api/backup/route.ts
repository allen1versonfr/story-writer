import { revalidatePath } from "next/cache";
import { backUp, backUpDaily, backupState, restore, useFolder as chooseFolder } from "@/lib/backup";
import { isWriting } from "@/lib/generate";
import { fromThisApp, isLocalHost } from "@/lib/guard";
import { stopLabels } from "@/lib/labels";
import { stopNotes } from "@/lib/memory";
import { PHONE_HEADER } from "@/lib/phone";
import { isImporting } from "@/lib/photo-import";

export const dynamic = "force-dynamic";

// Backups reach into the computer's folders, so they are managed only on the computer itself.
const onPhone = (request: Request) => request.headers.has(PHONE_HEADER);
const state = () => Response.json(backupState(), { headers: { "Cache-Control": "no-store" } });

export function GET(request: Request) {
  return !isLocalHost(request) || onPhone(request) ? new Response("Forbidden", { status: 403 }) : state();
}

export async function POST(request: Request) {
  if (!fromThisApp(request) || onPhone(request)) return new Response("Forbidden", { status: 403 });
  const { action, name, folder } = await request.json();
  try {
    if (action === "daily") await backUpDaily();
    else if (action === "now") await backUp();
    else if (action === "folder") await chooseFolder(String(folder ?? ""));
    else if (action === "restore") {
      if (isWriting() || isImporting()) throw new Error("A reply or photo import is still running. Wait for it to finish, then restore.");
      stopLabels();
      await stopNotes();
      await restore(String(name));
      revalidatePath("/", "layout");
    }
    return state();
  } catch (error) {
    return Response.json({ error: (error as Error).message }, { status: 400 });
  }
}
