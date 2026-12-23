import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { VIDEO_SECONDS } from "./media.ts";

const LIMIT_MS = 10 * 60_000;
const UNREADABLE = "This video can't be read. It may be damaged or in an unusual format.";

// Found by path, not imported, because the bundler would lose the program that lies beside the package's code.
const program = () =>
  path.join(/* turbopackIgnore: true */ process.cwd(), "node_modules", "ffmpeg-static", process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg");

/** Files come from strangers' links, so only real video files are opened, never playlists that point somewhere else. */
const SAFE = ["-hide_banner", "-nostdin", "-protocol_whitelist", "file", "-format_whitelist", "mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi"];

function run(args: string[], signal?: AbortSignal): Promise<{ out: Buffer; log: string; ok: boolean }> {
  if (!existsSync(program())) return Promise.reject(new Error("The app's video converter is missing. Install the app again."));
  return new Promise((resolve, reject) => {
    const child = spawn(program(), [...SAFE, ...args], { windowsHide: true, signal, timeout: LIMIT_MS });
    try {
      // Writing and games go first.
      if (child.pid) os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
    } catch {
      // It has already ended.
    }
    const out: Buffer[] = [];
    let log = "";
    child.stdout.on("data", (chunk) => out.push(chunk));
    child.stderr.on("data", (chunk) => (log = (log + chunk).slice(-20_000)));
    child.once("error", reject);
    child.once("close", (code) => resolve({ out: Buffer.concat(out), log, ok: code === 0 }));
  });
}

/** Whether a file starts the way video files do: MP4, MOV and 3GP, then WebM and MKV, then AVI. */
export function startsLikeVideo(head: Buffer): boolean {
  if (head.subarray(4, 8).toString("latin1") === "ftyp") return !/^(heic|heix|hevc|heim|mif1|msf1|avif|avis)/.test(head.subarray(8, 12).toString("latin1"));
  // Older camera files leave out the type and start with their contents.
  if (/^(moov|mdat|wide|free|skip)$/.test(head.subarray(4, 8).toString("latin1"))) return true;
  if (head.subarray(0, 4).toString("hex") === "1a45dfa3") return true;
  return head.subarray(0, 4).toString("latin1") === "RIFF" && head.subarray(8, 11).toString("latin1") === "AVI";
}

/** Makes an MP4 that plays on phones and in every browser: upright, at most 1280 pixels, 30 frames and a minute, without location data. */
export async function convert(source: string, target: string, signal?: AbortSignal) {
  const size = "scale='min(1280,iw)':'min(1280,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,format=yuv420p";
  const { ok, log } = await run(
    // prettier-ignore
    ["-i", source, "-t", String(VIDEO_SECONDS), "-map", "0:v:0", "-map", "0:a:0?", "-vf", size, "-fpsmax", "30",
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "24", "-c:a", "aac", "-b:a", "128k", "-ac", "2",
      "-map_metadata", "-1", "-map_chapters", "-1", "-movflags", "+faststart", "-f", "mp4", "-y", target],
    signal,
  );
  signal?.throwIfAborted();
  if (!ok) throw new Error(/No space left/i.test(log) ? "There's no space left on this drive." : UNREADABLE);
}

/** Still pictures, as JPEGs, spread evenly over a converted video. */
export async function stills(file: string, howMany: number): Promise<Buffer[]> {
  const { log } = await run(["-i", file]);
  const found = /Duration: (\d+):(\d+):([\d.]+)/.exec(log);
  if (!found) throw new Error(UNREADABLE);
  const seconds = Number(found[1]) * 3600 + Number(found[2]) * 60 + Number(found[3]);
  const pictures: Buffer[] = [];
  for (let i = 0; i < howMany; i++) {
    const at = ((i + 0.5) / howMany) * seconds;
    const { out } = await run(["-ss", at.toFixed(2), "-i", file, "-frames:v", "1", "-q:v", "3", "-c:v", "mjpeg", "-f", "image2pipe", "pipe:1"]);
    // Asking right at the end of a very short video can give nothing.
    if (out.length > 0) pictures.push(out);
  }
  if (pictures.length > 0) return pictures;
  const { out } = await run(["-i", file, "-frames:v", "1", "-q:v", "3", "-c:v", "mjpeg", "-f", "image2pipe", "pipe:1"]);
  if (out.length === 0) throw new Error(UNREADABLE);
  return [out];
}
