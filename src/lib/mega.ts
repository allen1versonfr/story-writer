import { API, File } from "megajs";
import { looksLikeVideo } from "./media.ts";

/** The library can also hand back editable files from an account; links only ever give plain ones. */
type Node = Pick<File, "name" | "size" | "directory" | "downloadId"> & {
  children?: Node[];
  download: (options: { maxConnections?: number }) => AsyncIterable<Uint8Array>;
};
export type MegaPhotos = { name: string; pictures: Node[]; unreadable: number };

const PICTURE = /\.(jpe?g|png|webp|gif)$/i;
const OTHER_PICTURE = /\.(heic|heif|avif|tiff?|bmp|raw|dng|cr2|nef|arw)$/i;

/** Finds the MEGA link in pasted text, which on a phone often comes with other words around it. */
export function readMegaLink(text: string): { url: string; subfolder?: string } {
  const found = text.match(/https?:\/\/(?:www\.)?mega\.(?:nz|io|app|co\.nz)\/[^\s"'<>]+/i)?.[0];
  if (!found) throw new Error("Paste a link that starts with https://mega.nz/");
  const { pathname, hash } = new URL(found);
  if (/^\/(collection|album)\//.test(pathname)) throw new Error("Album links don't work. Share the folder itself instead.");
  if (!/^#F?!.+!.+/.test(hash) && !(/^\/(folder|file)\/[\w-]+$/.test(pathname) && hash.length > 1)) {
    throw new Error("That link is missing its key. In MEGA, copy the whole link, including the part after #.");
  }
  // The library knows links to a file inside a folder, but not to a folder inside a folder.
  const [key, subfolder] = hash.split("/folder/");
  return { url: `https://mega.nz${pathname}${key}`, subfolder };
}

const all = (node: Node): Node[] => [node, ...(node.children ?? []).flatMap(all)];

export function explainMega(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  if (/bandwidth limit|EOVERQUOTA|\b509\b/i.test(text)) return "MEGA's free download limit is used up for now. Try again later.";
  if (/ENOENT|EBLOCKED|EACCESS|ETOOMANY|not found/i.test(text)) return "MEGA can't find that. The link may have been removed.";
  if (/decrypt|key/i.test(text)) return "The link's key is wrong. Copy the whole link from MEGA again.";
  if (/fetch failed|ENOTFOUND|ECONN|ETIMEDOUT|network/i.test(text)) return "Couldn't reach MEGA. Check the internet connection.";
  return `MEGA had a problem: ${text}`;
}

/** Lists the pictures and videos behind a link, subfolders included. Downloads none of them yet. */
export async function openMegaLink(text: string): Promise<MegaPhotos> {
  const { url, subfolder } = readMegaLink(text);
  // Tests run against a pretend MEGA on this computer.
  const gateway = process.env.STORY_MEGA_API;
  if (gateway) API.globalApi = new API(false, { gateway } as never);
  let root: Node;
  try {
    root = (await File.fromURL(url).loadAttributes()) as unknown as Node;
  } catch (error) {
    throw new Error(explainMega(error));
  }
  if (subfolder) {
    const inner = all(root).find((node) => node.directory && String(node.downloadId).split(",").at(-1) === subfolder);
    if (!inner) throw new Error("MEGA can't find that folder. The link may have been removed.");
    root = inner;
  }
  const files = all(root).filter((node) => !node.directory);
  const pictures = files.filter((file) => PICTURE.test(file.name ?? "") || looksLikeVideo(file.name ?? ""));
  const unreadable = files.filter((file) => OTHER_PICTURE.test(file.name ?? "")).length;
  if (pictures.length === 0) {
    throw new Error(
      unreadable
        ? "Those photos are in a format this app can't read, such as HEIC. Save them as JPG and share that folder."
        : "There are no pictures or videos behind that link.",
    );
  }
  return { name: root.name ?? "", pictures, unreadable };
}
