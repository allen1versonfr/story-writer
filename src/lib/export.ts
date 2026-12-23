import { paragraphs } from "./paragraphs.ts";
import { readPhoto, shrink } from "./photos.ts";
import { isVideo } from "./media.ts";
import { plainTitle } from "./chat-title.ts";
import { isQuestion } from "./prompt.ts";
import * as store from "./store.ts";
import type { Story } from "./types.ts";

/** The story itself: no messages from the reader, and no answers to questions about it. */
const scenes = (story: Story) => story.parts.filter((part) => !isQuestion(part.instruction));

export const storyAsText = (story: Story) =>
  `${[plainTitle(story.title), ...scenes(story).map((part) => paragraphs(part.text).join("\n\n"))].join("\n\n\n")}\n`;

/** A bigger video would make the file slow to open, so that one is shown as a still picture. */
const LARGEST_INSIDE = 20 * 1024 * 1024;

const escape = (text: string) => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

const STYLE = `:root{color-scheme:light dark}body{max-width:38rem;margin:3rem auto;padding:0 1.25rem;font:1.15rem/1.75 Georgia,serif;overflow-wrap:anywhere}
h1{font-weight:500;line-height:1.2}section+section{margin-top:3rem}img,video{display:block;max-width:100%;max-height:36rem;margin:1.5rem auto;border-radius:4px}
@media print{body{margin:0 auto}img,video{break-inside:avoid;max-height:16cm}}`;

/** One file that opens in any browser, with the pictures inside it. */
export async function storyAsPage(story: Story): Promise<string> {
  const picture = async (id: number) => {
    const photo = store.getPhoto(id);
    const bytes = photo && (await shrink(photo, 1000).catch(() => null));
    const video = bytes && isVideo(photo.file) && (await readPhoto(photo).catch(() => null));
    if (video && video.length <= LARGEST_INSIDE) {
      return `<video controls playsinline preload="none" aria-label="${escape(photo.note)}" poster="data:image/jpeg;base64,${bytes.toString("base64")}" src="data:video/mp4;base64,${video.toString("base64")}"></video>`;
    }
    return bytes ? `<img alt="${escape(photo.note)}" src="data:image/jpeg;base64,${bytes.toString("base64")}">` : "";
  };
  const sections: string[] = [];
  for (const part of scenes(story)) {
    const lines = paragraphs(part.text);
    const html: string[] = [];
    for (let i = 0; i <= lines.length; i++) {
      const here = part.pictures.filter((p) => (i < lines.length ? p.paragraph === i : p.paragraph >= i));
      for (const { photoId } of here) html.push(await picture(photoId));
      if (i < lines.length) html.push(`<p>${escape(lines[i])}</p>`);
    }
    sections.push(`<section>\n${html.filter(Boolean).join("\n")}\n</section>`);
  }
  const title = escape(plainTitle(story.title));
  return `<!doctype html>\n<html lang="en">\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width">\n<title>${title}</title>\n<style>${STYLE}</style>\n<h1>${title}</h1>\n${sections.join("\n")}\n</html>\n`;
}

/** A name Windows and phones accept. */
export const fileName = (title: string) =>
  plainTitle(title).replace(/[\\/:*?"<>|\p{Cc}]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80).replace(/[. ]+$/, "") || "Story";
