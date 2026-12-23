import path from "node:path";
import { isLocalHost } from "@/lib/guard";
import { MIME, readPhoto, shrink } from "@/lib/photos";
import { getPhoto } from "@/lib/store";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isLocalHost(request)) return new Response("Forbidden", { status: 403 });
  const photo = getPhoto(Number((await params).id) || 0);
  if (!photo) return new Response("Not found", { status: 404 });
  const small = new URL(request.url).searchParams.has("small");
  try {
    const bytes = small ? await shrink(photo, 480) : await readPhoto(photo);
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": small ? "image/jpeg" : MIME[path.extname(photo.file).slice(1)],
        "Cache-Control": "private, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response("The photo's file is missing", { status: 404 });
  }
}
