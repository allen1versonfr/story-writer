import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import sharp from "sharp";
import { backUp, backUpDaily, backupState, restore, useFolder as chooseFolder } from "../src/lib/backup.ts";
import { fileName, storyAsPage, storyAsText } from "../src/lib/export.ts";
import { DEFAULT_MODELS } from "../src/lib/models.ts";
import { addPhoto, readPhoto, removeCharacter } from "../src/lib/photos.ts";
import * as store from "../src/lib/store.ts";

const dir = mkdtempSync(path.join(tmpdir(), "story-writer-"));
process.env.STORY_DATA_DIR = path.join(dir, "data");
after(() => {
  store.closeDb();
  rmSync(dir, { recursive: true, force: true });
});
const free = { cost: 0, costExact: 1 };
const pause = () => new Promise((resolve) => setTimeout(resolve, 1100));

test("a backup brings back deleted chats and photos, leaves out keys, and keeps this computer's settings", async () => {
  const mara = store.saveCharacter(null, { name: "Mara", description: "", personality: "", appearance: "" });
  const picture = await sharp({ create: { width: 40, height: 40, channels: 3, background: "#aa5500" } }).png().toBuffer();
  await addPhoto(mara, "one.png", picture);
  const chat = store.saveStory(null, { title: "Harbor", promptId: null, characterIds: [mara], showPictures: 1 });
  store.addPart(chat, { instruction: "Go", text: "The lamp burned low.", ...free });
  store.saveSettings({ ...DEFAULT_MODELS, writing: { ...DEFAULT_MODELS.writing, apiKey: "very-secret-key" } });
  store.savePhoneAccess({ on: true, code: "code-hash", salt: "s", tokens: ["token-hash"] });

  await backUpDaily();
  await backUpDaily();
  const [first, ...rest] = backupState().backups;
  assert.deepEqual([rest.length, first.chats], [0, 1]);
  const raw = readFileSync(path.join(backupState().home, first.name)).toString("latin1");
  for (const secret of ["very-secret-key", "code-hash", "token-hash"]) assert.ok(!raw.includes(secret), secret);

  store.deleteStory(chat);
  removeCharacter(mara);
  store.saveStory(null, { title: "Later", promptId: null, characterIds: [], showPictures: 1 });
  await pause();
  await restore(first.name);
  assert.deepEqual(store.listStories().map((s) => s.title), ["Harbor"]);
  assert.equal(store.getStory(chat)!.parts[0].text, "The lamp burned low.");
  assert.deepEqual(await readPhoto(store.listPhotos(mara)[0]), picture);
  assert.equal(store.getSettings().writing.apiKey, "very-secret-key");
  assert.deepEqual(store.readPhoneAccess().tokens, ["token-hash"]);

  // What was there before restoring is a backup too.
  const [undo] = backupState().backups;
  assert.notEqual(undo.name, first.name);
  await pause();
  await restore(undo.name);
  assert.deepEqual(store.listStories().map((s) => s.title), ["Later"]);
  await assert.rejects(restore("../stories.db"), /gone/);
});

test("backups go to a chosen folder, keep ten, and touch nothing else there", async () => {
  const other = path.join(dir, "drive");
  await assert.rejects(chooseFolder(other), /doesn't exist/);
  await assert.rejects(chooseFolder("backups"), /doesn't exist/);
  mkdirSync(other);
  writeFileSync(path.join(other, "mine.txt"), "keep");
  await chooseFolder(`"${other}"`);
  const { home, backups } = backupState();
  assert.equal(home, path.join(other, "Story Writer backups"));
  for (let i = 0; i < 12; i++) writeFileSync(path.join(home, `stories-2020-01-${10 + i}-120000.db`), readFileSync(path.join(home, backups[0].name)));
  mkdirSync(path.join(home, "photos", "9"), { recursive: true });
  const unused = path.join(home, "photos", "9", `${"a".repeat(64)}.png`);
  writeFileSync(unused, "x");
  writeFileSync(path.join(home, "photos", "9", "holiday.png"), "x");
  await pause();
  await backUp();
  assert.equal(backupState().backups.length, 10);
  assert.equal(existsSync(unused), false);
  assert.ok(existsSync(path.join(home, "photos", "9", "holiday.png")) && existsSync(path.join(other, "mine.txt")));

  rmSync(other, { recursive: true });
  await assert.rejects(backUp(), /can't be found/);
  assert.match(backupState().error, /plug that in/);
  await chooseFolder("");
  assert.equal(backupState().error, "");
  assert.ok(!readdirSync(backupState().home).some((name) => name.endsWith(".part")));
});

test("search finds words in titles, characters, messages and replies, and takes symbols literally", () => {
  const ana = store.saveCharacter(null, { name: "Ana Bell", description: "", personality: "", appearance: "" });
  const id = store.saveStory(null, { title: "The pier", promptId: null, characterIds: [ana], showPictures: 1 });
  store.addPart(id, { instruction: "She finds a key", text: "Nothing here.", ...free });
  const second = store.addPart(id, { instruction: "Go", text: `${"Rain fell on the roof. ".repeat(10)}A 100% silver_locket lay there. ${"More rain. ".repeat(10)}`, ...free });
  for (const words of ["PIER", "ana b", "a key"]) assert.deepEqual(store.searchChats(words).map((f) => f.id), [id], words);
  const [found] = store.searchChats("SILVER_locket");
  assert.equal(found.partId, second);
  assert.match(found.snippet, /^\.\.\..*silver_locket lay.*\.\.\.$/);
  for (const words of ["100_", "silver%", "\\"]) assert.deepEqual(store.searchChats(words), [], words);
  assert.equal(store.searchChats("100%").length, 1);
});

test("an exported story has its pictures and scenes, without messages, answers or live HTML", async () => {
  const id = store.saveCharacter(null, { name: "Mara", description: "", personality: "", appearance: "" });
  await addPhoto(id, "a.png", await sharp({ create: { width: 40, height: 40, channels: 3, background: "#224466" } }).png().toBuffer());
  const [photo] = store.listPhotos(id);
  store.labelPhoto(photo.id, "", 'On a "pier"');
  const chat = store.saveStory(null, { title: "## Salt & <Smoke>", promptId: null, characterIds: [id], showPictures: 1 });
  const part = store.addPart(chat, { instruction: "SECRET MESSAGE", text: "First line.\n\nSecond <script>line</script>.", ...free });
  store.addPart(chat, { instruction: "Who is she?", text: "ANSWER", ...free });
  store.addPictures(part, [{ photoId: photo.id, paragraph: 1 }]);
  const story = store.getStory(chat)!;
  assert.equal(storyAsText(story), "Salt & <Smoke>\n\n\nFirst line.\n\nSecond <script>line</script>.\n");
  const page = await storyAsPage(story);
  assert.match(page, /<p>First line\.<\/p>\n<img alt="On a &quot;pier&quot;" src="data:image\/jpeg;base64,[^"]+">\n<p>Second &lt;script&gt;/);
  assert.doesNotMatch(page, /SECRET|ANSWER|<script/);
  assert.deepEqual([fileName("## A: b/c?"), fileName("..."), fileName("")], ["A b c", "Story", "Story"]);
});
