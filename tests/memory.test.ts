import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { wholeSentences, writeNextPart } from "../src/lib/generate.ts";
import { isNoting, partsToNote, pieces, readNotes, startNotes, stopNotes, withNew, writeNotes } from "../src/lib/memory.ts";
import { DEFAULT_MODELS } from "../src/lib/models.ts";
import { buildPrompt, promptText } from "../src/lib/prompt.ts";
import * as store from "../src/lib/store.ts";
import { fakeAi, type Seen } from "./fake-ai.ts";

const dir = mkdtempSync(path.join(tmpdir(), "story-writer-"));
process.env.STORY_DATA_DIR = dir;
const seen: Seen[] = [];
const server = fakeAi(seen, 1, ["writer:latest", "steady:latest"]);
const use = (model: string, context = 8192) =>
  store.saveSettings({
    ...DEFAULT_MODELS,
    writing: { ...DEFAULT_MODELS.writing, baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, model, fallback: "", context },
  });
const free = { cost: 0, costExact: 1 };
/** A chat of parts of about 340 tokens each, with a short reply length. */
function longChat(count: number) {
  const id = store.saveStory(null, { title: "Long", promptId: null, characterIds: [], showPictures: 0 });
  for (let i = 0; i < count; i++) store.addPart(id, { instruction: `Do ${i}.`, text: `Part ${i} begins. ${"The sea kept on. ".repeat(80)}`, ...free });
  store.saveDraft(id, "", 200);
  return id;
}
async function noted(id: number) {
  startNotes(id);
  while (isNoting(id)) await new Promise((resolve) => setTimeout(resolve, 5));
  return store.getStory(id)!;
}
const memoryOf = (id: number) => {
  const { memory, memoryUpto } = store.getStory(id)!;
  return { text: memory, upto: memoryUpto };
};

before(() => {
  store.saveTaste({ rules: "", learned: [], learning: false });
  return new Promise<void>((resolve) => void server.listen(0, "127.0.0.1", resolve));
});
after(async () => {
  await stopNotes();
  server.close();
  server.closeAllConnections();
  store.closeDb();
  rmSync(dir, { recursive: true, force: true });
});

test("a chat that fits gets no notes; a long one gets them before anything is forgotten", async () => {
  use("writer");
  const short = longChat(5);
  assert.equal(isNoting(short), false);
  assert.equal((await noted(short)).memory, "");

  const story = await noted(longChat(40));
  assert.match(story.memory, /^WHAT HAPPENED\n- Noted: Part 0 begins\.[^]*\n\nHOW THINGS STAND\n- Mara has the lantern\.$/);
  assert.ok(story.memoryUpto >= story.parts[0].id && story.memoryUpto < story.parts.at(-1)!.id);
  assert.deepEqual(partsToNote(story), []);
  const prompt = buildPrompt({ masterPrompt: null, characters: [], memory: memoryOf(story.id), parts: story.parts, instruction: "Go", words: 200, context: 8192 });
  assert.deepEqual([prompt.notesUsed, prompt.forgets, prompt.tooLong], [true, false, false]);
  assert.match(promptText(prompt), /THE STORY SO FAR[^]*Part 39 begins/);
  const without = buildPrompt({ masterPrompt: null, characters: [], parts: story.parts, instruction: "Go", words: 200, context: 8192 });
  assert.deepEqual([without.notesUsed, without.forgets], [false, true]);
});

test("the writer is sent the notes, and a new message doesn't wait for note taking", async () => {
  use("writer");
  const id = longChat(40);
  await noted(id);
  await writeNextPart(id, "Go on", 200, () => {});
  const sent = seen.filter((s) => s.url === "/api/chat" && !s.body.format).at(-1)!;
  assert.match(JSON.stringify(sent.body.messages), /THE STORY SO FAR/);
  store.editNotes(id, "");
  startNotes(id);
  assert.equal(isNoting(id), true);
  await writeNextPart(id, "Go on", 200, () => {});
  const story = await noted(id);
  assert.match(story.memory, /Part 0 begins/);
});

test("changing a part the notes cover starts them over, unless they were edited by hand", async () => {
  use("writer");
  const id = longChat(40);
  const { parts, memory, memoryUpto } = await noted(id);
  store.updatePart(parts.at(-1)!.id, "A new ending.");
  assert.equal(store.getStory(id)!.memory, memory);
  store.deletePart(parts[0].id);
  assert.deepEqual([store.getStory(id)!.memory, store.getStory(id)!.memoryUpto], ["", 0]);
  store.saveNotes(id, memory, memoryUpto);
  store.editNotes(id, "My own notes.");
  store.updatePart(parts[1].id, "Changed.");
  const after = store.getStory(id)!;
  assert.deepEqual([after.memory, after.memoryUpto, after.memoryState], ["My own notes.", memoryUpto, "stale"]);
});

test("notes survive editing, stay small, and long passages are split", async () => {
  const notes = { happened: ["One.", "Two."], now: ["Three."] };
  assert.deepEqual(readNotes(writeNotes(notes)), notes);
  assert.deepEqual(readNotes("Just a line\n* and another"), { happened: ["Just a line", "and another"], now: [] });
  const known = ["Tobin broke his right wrist when the winch slipped."];
  assert.deepEqual(withNew(known, ["Tobin broke his wrist when the winch slipped", "Tobin broke the lantern."]), [...known, "Tobin broke the lantern."]);
  const text = Array.from({ length: 30 }, (_, i) => `${i} ${"word ".repeat(50)}`.trim()).join("\n\n");
  assert.equal(pieces(text, 300).join("\n\n"), text);
  assert.ok(pieces(text, 300).length > 5);

  use("writer");
  const id = longChat(40);
  store.saveNotes(id, writeNotes({ happened: Array.from({ length: 60 }, (_, i) => `Event ${i} was long enough to matter a lot.`), now: [] }), 0);
  assert.match((await noted(id)).memory, /The merged start\./);
});

test("a local model is asked to carry on until the reply is long enough, unless short ones are wanted", async () => {
  use("steady:latest");
  const count = async (words: number, message = "She leaves") => {
    const id = store.saveStory(null, { title: "T", promptId: null, characterIds: [], showPictures: 0 });
    await writeNextPart(id, message, words, () => {});
    return store.getStory(id)!.parts[0].text.split(/\s+/).length;
  };
  const once = await count(200);
  assert.ok(once > 150 && once < 260, String(once));
  assert.ok((await count(1000)) >= 850);
  const last = seen.at(-1)!.body.messages as { role: string }[];
  assert.deepEqual(last.map((m) => m.role), ["user", "assistant", "user"]);
  assert.equal(await count(1000, "She leaves. Keep it short"), once);
  assert.equal(await count(1000, "Who is she?"), once);
  const limits = seen.filter((s) => (s.body.messages as unknown[])?.length === 3).map((s) => (s.body.options as { num_predict: number }).num_predict);
  assert.ok(limits.every((n) => n <= 1120), String(limits));
  assert.equal(wholeSentences('He ran. "Stop!" she said. Then the'), 'He ran. "Stop!" she said.');
  assert.equal(wholeSentences("No end here"), "No end here");
  assert.ok((await count(1000, "She cuts her hair short")) >= 850);
});
