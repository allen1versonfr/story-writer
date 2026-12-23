import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { learnStyle, readGuide, stopLearning, styleState } from "../src/lib/learn-style.ts";
import { DEFAULT_MODELS } from "../src/lib/models.ts";
import { buildPrompt } from "../src/lib/prompt.ts";
import * as store from "../src/lib/store.ts";
import { chunksOf, countWords, examplesFor, measure, MAX_PASSAGES, passagesFrom } from "../src/lib/style.ts";
import { fakeAi } from "./fake-ai.ts";

const dir = mkdtempSync(path.join(tmpdir(), "story-writer-"));
process.env.STORY_DATA_DIR = dir;
const ai = fakeAi();
before(async () => {
  await new Promise<void>((done) => ai.listen(0, "127.0.0.1", done));
  const baseUrl = `http://127.0.0.1:${(ai.address() as AddressInfo).port}`;
  store.saveSettings({ ...DEFAULT_MODELS, writing: { ...DEFAULT_MODELS.writing, baseUrl, model: "writer:latest", fallback: "" } });
});
after(() => {
  ai.close();
  store.closeDb();
  rmSync(dir, { recursive: true, force: true });
});

const paragraph = (start: string, words: number) => `${start} ${"word ".repeat(words - countWords(start) - 1)}end.`;
const tale = (start: string, paragraphs: number) => Array.from({ length: paragraphs }, (_, i) => paragraph(`${start} ${i}`, 80)).join("\n\n");

async function finished() {
  while (styleState().running) await new Promise((resolve) => setTimeout(resolve, 10));
  return styleState();
}

test("passages are short, cover the whole story and skip headings", () => {
  const passages = passagesFrom(`# Chapter 1\n\n${tale("Rain", 200)}\n\n***`);
  assert.equal(passages.length, MAX_PASSAGES);
  assert.ok(passages.every((text) => countWords(text) >= 60 && countWords(text) <= 170 && !text.includes("Chapter")));
  assert.ok(Number(/Rain (\d+)/.exec(passages.at(-1)!)![1]) > 180, "the end is covered too");
  assert.equal(passagesFrom(tale("Fog", 4).replaceAll("\n\n", "\n")).length, 2, "single line breaks also separate paragraphs");
  assert.ok(passagesFrom(`${"One short sentence here. ".repeat(100)}`).length > 1, "a wall of text is split between sentences");
});

test("long stories are sampled, short ones read whole", () => {
  assert.equal(chunksOf(tale("Rain", 400)).length, 6);
  assert.deepEqual(chunksOf("Just this."), ["Just this."]);
});

test("counts who tells the story, sentence length and dialogue", () => {
  assert.equal(measure('You run. You hide. "I see you," he says.'), 'It is told in second person: the main character is "you". Sentences have 3 words on average. About 33% of the text is dialogue.');
  assert.match(measure('I open my door. "You came," she says to me.'), /first person/);
  assert.match(measure("She opens her door. \u201cYou came,\u201d he says. \u201cI did, you know.\u201d"), /third person/);
  assert.doesNotMatch(measure("Regen f\u00e4llt. Niemand kommt."), /person/);
});

test("a guide leaves out what the AI left empty", () => {
  assert.equal(readGuide({ view: " ", sentences: "Keep  them short.", tone: 4 }), "Sentences: Keep them short.");
  assert.equal(readGuide(null), "");
});

test("learns a style in the background, then adds to it without losing edits to its name", async () => {
  assert.throws(() => learnStyle("Tiny", "Too short.", null), /at least 200 words/);
  learnStyle("Harbor noir", tale("Rain", 5), null);
  assert.throws(() => learnStyle("Second", tale("Fog", 5), null), /already learning/);
  const { styleId, error } = await finished();
  assert.equal(error, "");
  const style = store.getStyle(styleId)!;
  assert.equal(style.guide, "Sentences: Write like Rain 0.\nPace: Move fast.");
  assert.ok(style.passages.length > 0);

  store.saveStyle(style.id, { ...style, name: "Renamed", examples: 0 });
  learnStyle("ignored", tale("Fog", 5), style.id);
  await finished();
  const more = store.getStyle(style.id)!;
  assert.deepEqual([more.name, more.examples, more.guide], ["Renamed", 0, "Sentences: Merged.\nPace: Move fast."]);
  assert.ok(more.passages.some((text) => text.startsWith("Rain")) && more.passages.some((text) => text.startsWith("Fog")));
  assert.equal(store.listStyles().length, 1);
});

test("stopping changes nothing", async () => {
  const count = store.listStyles().length;
  learnStyle("Stopped", tale("Snow", 100), null);
  stopLearning();
  assert.match((await finished()).error, /Stopped/);
  assert.equal(store.listStyles().length, count);
});

test("a chat keeps its style, passes it to a branch and outlives it", () => {
  const styleId = store.saveStyle(null, { name: "S", guide: "Tone: Dry.", passages: [], examples: 1 });
  const id = store.saveStory(null, { title: "T", promptId: null, styleId, characterIds: [], showPictures: 0 });
  const part = store.addPart(id, { instruction: "", text: "One", cost: 0, costExact: 1 });
  store.saveStory(id, { title: "T2", promptId: null, characterIds: [], showPictures: 0 });
  assert.equal(store.getStory(id)!.styleId, styleId, "saving without a style leaves it alone");
  assert.equal(store.getStory(store.branchStory(part))!.styleId, styleId);
  store.deleteStyle(styleId);
  assert.equal(store.getStory(id)!.styleId, null);
});

test("the guide sits with the rules, and the closest examples with the message", () => {
  const style = { id: 1, name: "S", guide: "Tone: Dry.", passages: ["Snow fell on the mountain.", "She cooked in the kitchen.", "Waves hit the pier at the harbor."], examples: 1 };
  const input = { masterPrompt: null, characters: [], taste: "# THE READER'S RULES\n\nNo rain.", style, parts: [], words: 200, context: 16384 };
  const { system, turns } = buildPrompt({ ...input, instruction: "A boat reaches the harbor pier" });
  assert.ok(system.indexOf("Tone: Dry.") < system.indexOf("No rain."), "the reader's own rules have the last word");
  assert.match(turns[0].content, /Waves hit the pier[\s\S]*MY MESSAGE:\nA boat/);
  assert.doesNotMatch(buildPrompt({ ...input, instruction: "Who is she?" }).turns[0].content, /EXAMPLES/);
  assert.equal(examplesFor({ ...style, examples: 0 }, "harbor"), "");
});

test("the main photo is the first one until another is picked, and again once that is removed", () => {
  const id = store.saveCharacter(null, { name: "Ana", description: "", personality: "", appearance: "" });
  assert.equal(store.listPortraits().get(id), undefined);
  for (const file of ["a", "b"]) store.addPhoto(id, file, file);
  const [first, second] = store.listPhotos(id).map((photo) => photo.id);
  assert.equal(store.listPortraits().get(id), first);
  store.setPortrait(second);
  store.saveCharacter(id, { name: "Ana B", description: "", personality: "", appearance: "" });
  assert.equal(store.listPortraits().get(id), second);
  store.deletePhoto(second);
  assert.equal(store.listPortraits().get(id), first);
  assert.throws(() => store.setPortrait(second), /no longer exists/);
});
