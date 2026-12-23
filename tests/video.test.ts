import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import sharp from "sharp";
import { storyAsPage } from "../src/lib/export.ts";
import { count, countOf, MOMENTS } from "../src/lib/media.ts";
import { writeNextPart } from "../src/lib/generate.ts";
import { importState, isImporting, startImport } from "../src/lib/photo-import.ts";
import { addFile, analyzePhotos, fileOf, forVision, removePhotos, shrink } from "../src/lib/photos.ts";
import * as store from "../src/lib/store.ts";
import { sendFile } from "../src/lib/send-file.ts";
import { startsLikeVideo } from "../src/lib/video.ts";
import { fakeAi, type Seen } from "./fake-ai.ts";
import { fakeMega } from "./fake-mega.ts";

const dir = mkdtempSync(path.join(tmpdir(), "story-writer-"));
process.env.STORY_DATA_DIR = dir;
const ffmpeg = path.join("node_modules", "ffmpeg-static", process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg");
const seen: Seen[] = [];
const server = fakeAi(seen);
const person = (name: string) => store.saveCharacter(null, { name, description: "", personality: "", appearance: "" });

/** A made-up clip, encoded the way the arguments say. */
function clip(name: string, seconds: number, size: string, ...encode: string[]): Buffer {
  const file = path.join(dir, name);
  execFileSync(ffmpeg, ["-v", "error", "-f", "lavfi", "-i", `testsrc2=size=${size}:rate=30:duration=${seconds}`, "-f", "lavfi", "-i", `sine=duration=${seconds}`, ...encode, "-y", file]);
  return readFileSync(file);
}
const inPieces = async function* (bytes: Buffer) {
  for (let i = 0; i < bytes.length; i += 65_536) yield bytes.subarray(i, i + 65_536);
};
function about(file: string) {
  try {
    execFileSync(ffmpeg, ["-hide_banner", "-i", file], { stdio: "pipe" });
  } catch (error) {
    return String((error as { stderr: Buffer }).stderr);
  }
  return "";
}

before(() => new Promise<void>((resolve) => void server.listen(0, "127.0.0.1", resolve)));
after(() => {
  server.close();
  server.closeAllConnections();
  store.closeDb();
  rmSync(dir, { recursive: true, force: true });
});

test("counts in words and tells videos from pictures by their contents", async () => {
  assert.deepEqual([count(0), count(1), count(0, 1), count(3, 2)], ["0 photos", "1 photo", "1 video", "3 photos and 2 videos"]);
  assert.equal(countOf([{ file: "a.png" }, { file: "b.mp4" }]), "1 photo and 1 video");
  assert.equal(startsLikeVideo(Buffer.from("\0\0\0\x18ftypheic\0\0\0\0", "latin1")), false);
  assert.equal(startsLikeVideo(await sharp({ create: { width: 9, height: 9, channels: 3, background: "red" } }).webp().toBuffer()), false);
});

test("an iPhone-style clip becomes an MP4 that plays anywhere, once, and leaves nothing behind", async () => {
  const id = person("Ana");
  const phone = clip("phone.mov", 2, "1920x1080", "-c:v", "libx265", "-x265-params", "log-level=error", "-preset", "ultrafast", "-pix_fmt", "yuv420p10le", "-tag:v", "hvc1", "-metadata", "location=+51.5-000.1/");
  assert.deepEqual(await addFile(id, "IMG_1.MOV", inPieces(phone)), { video: true, added: true });
  assert.deepEqual(await addFile(id, "again.mov", inPieces(phone)), { video: true, added: false });
  const [video] = store.listPhotos(id);
  const facts = about(fileOf(video));
  assert.match(facts, /Video: h264.*yuv420p.*1280x720/);
  assert.match(facts, /Audio: aac/);
  assert.doesNotMatch(facts, /51\.5/);
  assert.equal((await sharp(await shrink(video, 480)).metadata()).width, 480);
  assert.deepEqual(readdirSync(path.join(dir, "incoming")), []);

  rmSync(`${fileOf(video)}.jpg`);
  assert.equal((await sharp(await shrink(video, 480)).metadata()).width, 480, "the still is made again after a restore");
  const file = fileOf(video);
  removePhotos([video.id]);
  assert.ok(!existsSync(file) && !existsSync(`${file}.jpg`));
});

test("keeps the first minute, stands sideways clips up, and reads short and WebM ones", async () => {
  const id = person("Bo");
  const plain = clip("plain.mp4", 1, "320x180", "-c:v", "libx264", "-preset", "ultrafast");
  writeFileSync(path.join(dir, "flat.mp4"), plain);
  execFileSync(ffmpeg, ["-v", "error", "-display_rotation", "90", "-i", path.join(dir, "flat.mp4"), "-c", "copy", "-y", path.join(dir, "turned.mp4")]);
  const files = {
    long: clip("long.mp4", 70, "160x90", "-c:v", "libx264", "-preset", "ultrafast"),
    turned: readFileSync(path.join(dir, "turned.mp4")),
    blink: clip("blink.webm", 0.1, "160x90", "-c:v", "libvpx", "-c:a", "libvorbis"),
  };
  const results = await Promise.all(Object.entries(files).map(([name, bytes]) => addFile(id, name, inPieces(bytes))));
  assert.ok(results.every((result) => result.added));
  const [long, turned, blink] = ["long", "turned", "blink"].map((name) => store.listPhotos(id).find((video) => video.name === name)!);
  assert.match(about(fileOf(long)), /Duration: 00:01:00/);
  assert.match(about(fileOf(turned)), /180x320/);
  assert.equal((await forVision(long, 768)).length, MOMENTS);
  assert.ok((await forVision(blink, 768)).length > 0);
});

test("refuses broken videos and lists that point at other files", async () => {
  const id = person("Cy");
  const broken = Buffer.concat([Buffer.from("\0\0\0\x18ftypmp42", "latin1"), Buffer.alloc(900, 7)]);
  await assert.rejects(addFile(id, "a.mp4", inPieces(broken)), /can't be read/);
  await assert.rejects(addFile(id, "a.mp4", inPieces(Buffer.from("#EXTM3U\n#EXTINF:1,\nfile:///C:/secret.mp4\n"))), /Not a JPG/);
  assert.equal(store.listPhotos(id).length, 0);
  assert.deepEqual(readdirSync(path.join(dir, "incoming")), []);
});

test("a video from MEGA is described from several moments, played in pieces and exported", async () => {
  const { vision, writing } = store.getSettings();
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  store.saveSettings({ writing: { ...writing, baseUrl, model: "writer" }, vision: { ...vision, baseUrl, model: "eyes:9b" } });
  const mega = await fakeMega("tess_gale", {
    "walk.mp4": clip("walk.mp4", 2, "320x180", "-c:v", "libx264", "-preset", "ultrafast"),
    "bad.mov": Buffer.from("nope"),
  });
  process.env.STORY_MEGA_API = mega.gateway;
  const id = person("Tess");
  startImport(mega.link, id);
  while (isImporting()) await new Promise((resolve) => setTimeout(resolve, 20));
  mega.server.close();
  assert.match(importState()!.note, /^Added 1 video\. Couldn't add 1\./);

  seen.length = 0;
  await analyzePhotos(id, [], "", () => {}, new AbortController().signal);
  const [message] = seen[0].body.messages as { images: string[]; content: string }[];
  assert.equal(message.images.length, MOMENTS);
  assert.match(message.content, /moments of one short video/);
  const [video] = store.listPhotos(id);
  assert.ok(video.note && video.looks);

  const ask = (range: string | null = null) => sendFile(fileOf(video), range, {});
  const whole = Buffer.from(await (await ask()).arrayBuffer());
  const part = await ask("bytes=0-1");
  assert.deepEqual([part.status, part.headers.get("content-range")], [206, `bytes 0-1/${whole.length}`]);
  assert.ok(Buffer.from(await part.arrayBuffer()).equals(whole.subarray(0, 2)));
  assert.ok(Buffer.from(await (await ask("bytes=-5")).arrayBuffer()).equals(whole.subarray(-5)));
  assert.equal((await ask(`bytes=${whole.length}-`)).status, 416);

  const story = store.saveStory(null, { title: "Walk", promptId: null, showPictures: 1, characterIds: [id] });
  await writeNextPart(story, "", 500, () => {});
  assert.equal(store.getStory(story)!.parts[0].pictures[0].photoId, video.id);
  assert.match(await storyAsPage(store.getStory(story)!), /<video controls[^>]+poster="data:image\/jpeg;base64,[^>]+src="data:video\/mp4;base64,/);
});
