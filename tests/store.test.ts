import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { castOf } from "../src/lib/cast.ts";
import * as store from "../src/lib/store.ts";

const dir = mkdtempSync(path.join(tmpdir(), "story-writer-"));
process.env.STORY_DATA_DIR = dir;
after(() => {
  store.closeDb();
  rmSync(dir, { recursive: true, force: true });
});

const free = { cost: 0, costExact: 1 };
const person = (name: string) => store.saveCharacter(null, { name, description: "", personality: "", appearance: "" });

test("a story remembers its characters, prompt, parts and draft after reopening", () => {
  const promptId = store.savePrompt(null, { title: "Noir", body: "Rain." });
  const characterIds = [person("Ana"), person("Ben")];
  const id = store.saveStory(null, { title: "Harbor", promptId, characterIds, showPictures: 1 });
  store.saveDraft(id, "A knock", 2000);
  store.closeDb();

  const story = store.getStory(id)!;
  assert.equal(story.promptId, promptId);
  assert.deepEqual(story.characterIds.sort(), characterIds.sort());
  assert.equal(story.draftInstruction, "A knock");

  store.addPart(id, { instruction: "A knock", text: "One", cost: 0.5, costExact: 1 });
  const second = store.addPart(id, { instruction: "", text: "Two", cost: 0.25, costExact: 0 });
  store.updatePart(second, "Two, edited");
  assert.deepEqual(store.getStory(id)!.parts.map((p) => p.text), ["One", "Two, edited"]);
  assert.equal(store.getStory(id)!.draftInstruction, "");
  assert.equal(store.getStory(id)!.replyWords, 2000);
  store.deletePart(second);
  assert.equal(store.getStory(id)!.spent, 0.75, "deleting a part does not refund it");
});

test("deleting a character or prompt keeps the story", () => {
  const promptId = store.savePrompt(null, { title: "P", body: "B" });
  const characterId = person("Cy");
  const id = store.saveStory(null, { title: "Kept", promptId, characterIds: [characterId], showPictures: 1 });
  store.addPart(id, { instruction: "", text: "Text", ...free });
  store.deleteCharacter(characterId);
  store.deletePrompt(promptId);
  const story = store.getStory(id)!;
  assert.deepEqual([story.promptId, story.characterIds, story.parts.length], [null, [], 1]);
});

test("a failed story save changes nothing", () => {
  const characterId = person("Di");
  const id = store.saveStory(null, { title: "Before", promptId: null, characterIds: [characterId], showPictures: 1 });
  assert.throws(() => store.saveStory(id, { title: "After", promptId: null, characterIds: [99999], showPictures: 1 }));
  assert.equal(store.getStory(id)!.title, "Before");
  assert.deepEqual(store.getStory(id)!.characterIds, [characterId]);
});

test("a story prompt keeps its characters, and outlives them", () => {
  const cast = [person("Eve"), person("Finn")];
  const id = store.saveStoryPrompt(null, { title: "Ferry", body: "The last ferry leaves.", characterIds: cast });
  const saved = () => store.listStoryPrompts().find((p) => p.id === id);
  assert.deepEqual(saved(), { id, title: "Ferry", body: "The last ferry leaves.", characterIds: cast });
  store.saveStoryPrompt(id, { title: "Ferry", body: "It sinks.", characterIds: [cast[1]] });
  assert.throws(() => store.saveStoryPrompt(id, { title: "X", body: "X", characterIds: [99999] }));
  assert.deepEqual([saved()!.body, saved()!.characterIds], ["It sinks.", [cast[1]]]);
  store.deleteCharacter(cast[1]);
  assert.deepEqual(saved()!.characterIds, []);
  store.deleteStoryPrompt(id);
  assert.equal(saved(), undefined);
});

test("each chat picks a personality, and deleting it goes back to the usual one", () => {
  const [mara, tobin] = [person("Mara"), person("Tobin")];
  const find = (id: number) => store.listCharacters().find((c) => c.id === id)!;
  store.saveAlternates(mara, [{ id: null, name: "Young", notes: "Reckless" }, { id: null, name: "Old", notes: "Bitter" }]);
  store.saveAlternates(tobin, [{ id: null, name: "Drunk", notes: "Loud" }]);
  const [young, old] = find(mara).alternates;
  const base = { title: "T", promptId: null, characterIds: [mara, tobin], showPictures: 1 };
  const one = store.saveStory(null, { ...base, personalities: { [mara]: young.id, [tobin]: young.id } });
  const two = store.saveStory(null, base);
  const personality = (chat: number) => {
    const { characterIds, personalities } = store.getStory(chat)!;
    return castOf(store.listCharacters(), characterIds, personalities).find((c) => c.id === mara)!.personality;
  };
  assert.deepEqual(store.getStory(one)!.personalities, { [mara]: young.id }, "nobody gets another character's personality");
  assert.deepEqual([personality(one), personality(two)], ["Reckless", ""]);
  store.saveAlternates(mara, [{ id: young.id, name: "Young", notes: "Fearless" }, old]);
  assert.equal(personality(one), "Fearless");
  store.saveAlternates(mara, [old]);
  assert.deepEqual([personality(one), find(mara).alternates, find(tobin).alternates.length], ["", [old], 1]);
});

test("a branch copies the chat up to a reply and leaves the first one alone", () => {
  const ana = person("Ana");
  store.saveAlternates(ana, [{ id: null, name: "Young", notes: "Reckless" }]);
  const young = store.listCharacters().find((c) => c.id === ana)!.alternates[0].id;
  store.addPhoto(ana, "branch.jpg", "branch.jpg");
  const photoId = store.listPhotos(ana)[0].id;
  const id = store.saveStory(null, { title: "Tides", promptId: null, characterIds: [ana], personalities: { [ana]: young }, showPictures: 0, creativity: 5 });
  const [one, two, three] = ["One", "Two", "Three"].map((text) => store.addPart(id, { instruction: `Say ${text}`, text, cost: 0.5, costExact: 1 }));
  store.addPictures(one, [{ photoId, paragraph: 0 }]);
  store.saveNotes(id, "Notes on one", one);
  const before = store.getStory(id);

  const branch = store.getStory(store.branchStory(two))!;
  assert.deepEqual(branch.parts.map((p) => [p.instruction, p.text, p.cost]), [["Say One", "One", 0], ["Say Two", "Two", 0]]);
  assert.deepEqual([branch.title, branch.spent, branch.creativity, branch.showPictures], ["Tides (branch 1)", 0, 5, 0]);
  assert.deepEqual([branch.characterIds, branch.personalities], [[ana], { [ana]: young }]);
  assert.deepEqual(branch.parts[0].pictures, [{ photoId, paragraph: 0 }]);
  assert.deepEqual([branch.memory, branch.memoryUpto], ["Notes on one", branch.parts[0].id]);
  assert.deepEqual(store.getStory(id), before);

  store.saveNotes(id, "Notes on all three", three);
  const early = store.getStory(store.branchStory(two))!;
  assert.deepEqual([early.title, early.memory, early.memoryUpto], ["Tides (branch 2)", "", 0], "notes on later parts would give them away");
  store.deleteStory(id);
  assert.equal(store.getStory(branch.id)!.parts.length, 2);
  assert.throws(() => store.branchStory(two), /no longer exists/);
});

test("creativity starts in the middle and survives a save that doesn't mention it", () => {
  const base = { title: "T", promptId: null, characterIds: [], showPictures: 1 };
  const id = store.saveStory(null, base);
  assert.equal(store.getStory(id)!.creativity, 3);
  store.saveStory(id, { ...base, creativity: 4 });
  store.saveStory(id, base);
  assert.equal(store.getStory(id)!.creativity, 4);
});
