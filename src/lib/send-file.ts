import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";

/** The part of a file a player asks for, such as "bytes=0-1". */
function wanted(header: string | null, size: number): { start: number; end: number } | null {
  const found = /^bytes=(\d*)-(\d*)$/.exec(header ?? "");
  if (!found || (!found[1] && !found[2])) return null;
  const start = found[1] ? Number(found[1]) : Math.max(0, size - Number(found[2]));
  const end = found[1] && found[2] ? Math.min(Number(found[2]), size - 1) : size - 1;
  return { start, end };
}

/** Sends a file, or only the part asked for. iPhones refuse to play a video without that. */
export async function sendFile(file: string, range: string | null, headers: Record<string, string>): Promise<Response> {
  const { size } = await stat(file);
  const part = wanted(range, size);
  if (part && part.start > part.end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  const { start, end } = part ?? { start: 0, end: size - 1 };
  return new Response(Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream, {
    status: part ? 206 : 200,
    headers: {
      ...headers,
      "Content-Length": String(end - start + 1),
      "Accept-Ranges": "bytes",
      ...(part && { "Content-Range": `bytes ${start}-${end}/${size}` }),
    },
  });
}
