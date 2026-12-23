import path from "node:path";
import { isLocalHost } from "@/lib/guard";
import { fileOf, MIME, shrink } from "@/lib/photos";
import { sendFile } from "@/lib/send-file";
import { getPhoto } from "@/lib/store";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isLocalHost(request)) return new Response("Forbidden", { status: 403 });
  const photo = getPhoto(Number((await params).id) || 0);
  if (!photo) return new Response("Not found", { status: 404 });
  const headers = { "Cache-Control": "private, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" };
  try {
    if (new URL(request.url).searchParams.has("small")) {
      return new Response(new Uint8Array(await shrink(photo, 480)), { headers: { ...headers, "Content-Type": "image/jpeg" } });
    }
    const type = MIME[path.extname(photo.file).slice(1)];
    return await sendFile(fileOf(photo), request.headers.get("range"), { ...headers, "Content-Type": type });
  } catch {
    return new Response("The photo's file is missing", { status: 404 });
  }
}
