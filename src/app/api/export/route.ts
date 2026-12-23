import { fileName, storyAsPage, storyAsText } from "@/lib/export";
import { isLocalHost } from "@/lib/guard";
import { getStory } from "@/lib/store";

export const dynamic = "force-dynamic";

/** The story as a file to save: a web page with its pictures, or plain text. */
export async function GET(request: Request) {
  if (!isLocalHost(request)) return new Response("Forbidden", { status: 403 });
  const { searchParams } = new URL(request.url);
  const story = getStory(Number(searchParams.get("chat")) || 0);
  if (!story) return new Response("This chat no longer exists.", { status: 404 });
  const plain = searchParams.get("as") === "text";
  const name = `${fileName(story.title)}.${plain ? "txt" : "html"}`;
  return new Response(plain ? storyAsText(story) : await storyAsPage(story), {
    headers: {
      "Content-Type": `text/${plain ? "plain" : "html"}; charset=utf-8`,
      "Content-Disposition": `attachment; filename="story.${plain ? "txt" : "html"}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()]/g, escape)}`,
      "Cache-Control": "no-store",
    },
  });
}
