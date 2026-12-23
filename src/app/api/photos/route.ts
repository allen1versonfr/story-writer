import { fromThisApp } from "@/lib/guard";
import { addPhoto } from "@/lib/photos";

const LIMIT = 40 * 1024 * 1024;

export async function POST(request: Request) {
  if (!fromThisApp(request)) return new Response("Forbidden", { status: 403 });
  if (Number(request.headers.get("content-length")) > LIMIT) {
    return Response.json({ error: "Larger than 40 MB." }, { status: 413 });
  }
  const params = new URL(request.url).searchParams;
  try {
    const bytes = Buffer.from(await request.arrayBuffer());
    const added = await addPhoto(Number(params.get("characterId")), params.get("name") ?? "", bytes);
    return Response.json({ added });
  } catch (error) {
    return Response.json({ error: (error as Error).message }, { status: 400 });
  }
}
