import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { cost, dollars, estimate } from "../src/lib/cost.ts";
import { findRun, rewritePassage, runReply, stopWriting, suggestIdeas, writeNextPart, withoutPreamble } from "../src/lib/generate.ts";
import { changedText, hopefuls } from "../src/lib/learn.ts";
import { DEFAULT_MODELS } from "../src/lib/models.ts";
import { ollamaEnv } from "../src/lib/ollama-program.ts";
import { nextModel, publicModel } from "../src/lib/settings.ts";
import * as store from "../src/lib/store.ts";
import { fakeAi, type Seen } from "./fake-ai.ts";

const dir = mkdtempSync(path.join(tmpdir(), "story-writer-"));
process.env.STORY_DATA_DIR = dir;
const seen: Seen[] = [];
const installed = ["writer:latest", "eyes:9b"];
const server = fakeAi(seen, 5, installed);
const base = () => `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const online = { service: "online" as const, apiKey: "test-key", fallback: "", context: 100_000, reasoning: "none", priceIn: 1, priceOut: 10 };
const use = (model: string) =>
  store.saveSettings({ ...DEFAULT_MODELS, writing: { ...online, baseUrl: `${base()}/v1`, model } });
const useOllama = (model: string, fallback = "", context = 8192) =>
  store.saveSettings({ ...DEFAULT_MODELS, writing: { ...DEFAULT_MODELS.writing, baseUrl: base(), model, fallback, context } });
const newStory = () => {
  const promptId = store.savePrompt(null, { title: "Rules", body: "Always past tense." });
  return store.saveStory(null, { title: "T", promptId, characterIds: [], showPictures: 1 });
};

before(() => new Promise<void>((resolve) => void server.listen(0, "127.0.0.1", resolve)));
after(() => {
  server.close();
  server.closeAllConnections();
  store.closeDb();
  rmSync(dir, { recursive: true, force: true });
});

test("saves the reply with the cost the service reported", async () => {
  use("normal");
  const id = newStory();
  let streamed = "";
  await writeNextPart(id, "Go", 500, (text) => (streamed += text));
  const story = store.getStory(id)!;
  assert.match(streamed, /café/);
  assert.equal(story.parts[0].text, streamed.trim());
  assert.deepEqual([story.parts[0].cost, story.parts[0].costExact], [0.0123, 1]);
  const { headers, body } = seen.at(-1)!;
  assert.equal(headers.authorization, "Bearer test-key");
  assert.equal(body.max_completion_tokens, 1000);
  assert.equal(body.reasoning_effort, "none");
  assert.match(JSON.stringify(body.messages), /Always past tense/);
});

test("works out the cost, counting thinking, when the service gives only tokens", async () => {
  use("no-cost");
  const id = newStory();
  await writeNextPart(id, "", 500, () => {});
  const [part] = store.getStory(id)!.parts;
  assert.deepEqual([part.cost, part.costExact], [(1000 * 1 + 300 * 10) / 1e6, 0]);
});

test("stopping keeps what was written and frees the story", async () => {
  use("slow");
  const id = newStory();
  const outcome = await writeNextPart(id, "", 500, (text) => text.startsWith("Line 5") && stopWriting(id));
  assert.match(outcome.note, /Stopped/);
  const story = store.getStory(id)!;
  assert.match(story.parts[0].text, /Line 5/);
  assert.ok(story.parts[0].cost > 0);
  use("normal");
  await writeNextPart(id, "", 500, () => {});
  assert.equal(store.getStory(id)!.parts.length, 2);
});

test("a second request for the same story is refused while one runs", async () => {
  use("normal");
  const id = newStory();
  const first = writeNextPart(id, "", 500, () => {});
  await assert.rejects(writeNextPart(id, "", 500, () => {}), /already being written/);
  await first;
  assert.equal(store.getStory(id)!.parts.length, 1);
});

test("trying again replaces the newest reply only once a whole new one arrives", async () => {
  use("normal");
  const id = newStory();
  await writeNextPart(id, "First", 500, () => {});
  await writeNextPart(id, "Second", 500, () => {});
  const [first, second] = store.getStory(id)!.parts;
  await writeNextPart(id, "Second", 500, () => {}, { replaces: second.id });
  const sent = JSON.stringify(seen.at(-1)!.body.messages);
  assert.equal(sent.match(/Second/g)!.length, 1);
  const after = store.getStory(id)!.parts;
  assert.deepEqual([after.length, after[0].id, after[1].id === second.id], [2, first.id, false]);

  use("broke");
  await assert.rejects(writeNextPart(id, "Second", 500, () => {}, { replaces: after[1].id }));
  use("slow");
  const stop = (text: string) => text.startsWith("Line 5") && stopWriting(id);
  assert.match((await writeNextPart(id, "Second", 500, stop, { replaces: after[1].id })).note, /earlier reply is still here/);
  assert.equal(store.getStory(id)!.parts.length, 3);
  assert.equal(store.getStory(id)!.parts[1].id, after[1].id);
});

test("a dropped connection keeps the text; a refusal keeps the instruction and hides the key", async () => {
  use("drops");
  const id = newStory();
  assert.match((await writeNextPart(id, "", 500, () => {})).note, /so far is in the story/);
  use("broke");
  await assert.rejects(writeNextPart(id, "Keep me", 500, () => {}), (error: Error) => {
    assert.match(error.message, /403.*No credits left/);
    assert.doesNotMatch(error.message, /test-key/);
    return true;
  });
  const story = store.getStory(id)!;
  assert.deepEqual([story.parts.length, story.draftInstruction], [1, "Keep me"]);
});

test("estimates follow the listed prices, doubling for very long prompts", () => {
  const grok = { service: "online" as const, model: "grok-4.3", baseUrl: "https://api.x.ai/v1", reasoning: "none", priceIn: 1.25, priceOut: 2.5 };
  assert.equal(cost(grok, 100_000, 1000), 0.1275);
  assert.equal(cost(grok, 200_000, 1000), 0.505);
  assert.equal(cost({ ...grok, service: "ollama" }, 100_000, 1000), 0);
  const { likely, most } = estimate(grok, "a".repeat(4000), 1000);
  assert.ok(Math.abs(likely - 0.004625) < 1e-9 && Math.abs(most - 0.00625) < 1e-9);
  assert.deepEqual([dollars(0), dollars(0.00001), dollars(0.0046), dollars(2)], ["$0.00", "under $0.0001", "$0.0046", "$2.00"]);
});

test("a saved key never follows a change of service or reaches the browser", () => {
  const saved = { ...online, baseUrl: "https://api.x.ai/v1", apiKey: "secret", model: "m" };
  const form = { ...saved, apiKey: "" };
  assert.equal(nextModel(saved, form).apiKey, "secret");
  assert.equal(nextModel(saved, { ...form, baseUrl: "https://other.example/v1" }).apiKey, "");
  assert.throws(() => nextModel(saved, { ...form, baseUrl: "http://other.example/v1" }), /https/);
  assert.doesNotMatch(JSON.stringify(publicModel(saved)), /secret/);
  const local = nextModel(saved, { ...form, service: "ollama", baseUrl: "http://192.168.1.5:11434/v1/" });
  assert.deepEqual([local.baseUrl, local.apiKey, local.priceIn], ["http://192.168.1.5:11434", "", 0]);
});

test("Ollama gets the rules as the system prompt, enough memory, and no silent cutting", async () => {
  useOllama("writer");
  const id = newStory();
  await writeNextPart(id, "Go", 80, () => {});
  const { url, body } = seen.at(-1)!;
  assert.equal(url, "/api/chat");
  assert.deepEqual([body.think, body.truncate, body.shift], [false, false, false]);
  assert.deepEqual(body.options, { num_ctx: 8192, num_predict: 160 });
  const messages = body.messages as { role: string; content: string }[];
  assert.deepEqual(messages.map((m) => m.role), ["system", "user"]);
  assert.equal(messages[0].content, "Always past tense.");
  const [part] = store.getStory(id)!.parts;
  assert.match(part.text, /café/);
  assert.equal(part.cost, 0);
});

test("uses the fallback only when the main model is missing, and explains when neither is there", async () => {
  const id = newStory();
  useOllama("absent:1b", "writer");
  await writeNextPart(id, "", 500, () => {});
  assert.equal(seen.at(-1)!.body.model, "writer");
  useOllama("absent:1b", "also-absent");
  await assert.rejects(writeNextPart(id, "", 500, () => {}), /isn't installed/);
  const { writing } = store.getSettings();
  store.saveSettings({ ...DEFAULT_MODELS, writing: { ...writing, baseUrl: "http://127.0.0.1:1" } });
  await assert.rejects(writeNextPart(id, "", 500, () => {}), /isn't running/);
  useOllama("writer");
  await writeNextPart(id, "", 500, () => {});
  assert.equal(store.getStory(id)!.parts.length, 2);
});

test("settings from the first version become the writing model", () => {
  const first = { baseUrl: "https://api.x.ai/v1", apiKey: "k", model: "grok-4.3", reasoning: "none", priceIn: 1.25, priceOut: 2.5 };
  store.saveSettings(first as never);
  const { writing, vision } = store.getSettings();
  assert.deepEqual([writing.service, writing.apiKey, writing.model, vision.model], ["online", "k", "grok-4.3", "qwen3.5:9b"]);
});

test("a page that lost its connection can catch up on a reply, while it runs and after", async () => {
  use("slow");
  const id = newStory();
  assert.equal(findRun(id), null);
  let checked = false;
  const send = () => {
    if (checked) return;
    checked = true;
    const run = findRun(id)!;
    assert.deepEqual([run.id, run.message, run.end], ["a", "Go on", null]);
    assert.ok(run.text.length > 0);
    assert.equal(findRun(id, "b"), null);
    stopWriting(id);
  };
  const end = await runReply("a", { storyId: id, instruction: "Go on", words: 500 }, send);
  assert.ok(checked && "done" in end && end.done.partId);
  assert.equal(findRun(id), null);
  assert.deepEqual(findRun(id, "a")!.end, end);
  assert.match(((await runReply("c", { storyId: 999, instruction: "", words: 500 }, () => {})) as { error: string }).error, /no longer exists/);
});

test("learns from messages, edits and second tries, and tells the writer", async () => {
  useOllama("writer");
  const id = newStory();
  store.saveTaste({ rules: "Present tense.", learned: [], learning: true });
  await writeNextPart(id, "He opens the door", 500, () => {});
  assert.deepEqual(store.getTaste().learned, []);
  const first = store.getStory(id)!.parts[0];
  store.updatePart(first.id, "Short. He opened it and stepped through without another word to anyone.");
  const { note } = await writeNextPart(id, "Then he leaves", 500, () => {});
  assert.match(note, /Learned for next time: Avoid flashbacks\./);
  assert.deepEqual(store.getTaste().learned, ["Avoid flashbacks."]);
  assert.equal(store.takeEdit(store.getStory(id)!.parts[1].id), null);
  const second = store.getStory(id)!.parts[1];
  await writeNextPart(id, "Then he leaves", 500, () => {}, { replaces: second.id, feedback: "too many flashbacks" });
  assert.deepEqual(store.getTaste().learned, ["Avoid flashbacks."]);
  assert.equal(store.getStory(id)!.parts.at(-1)!.instruction, "Then he leaves");
  const sent = JSON.stringify(seen.filter((s) => s.url === "/api/chat" && !s.body.format).at(-1)!.body);
  assert.match(sent, /Present tense\..*Avoid flashbacks\..*too many flashbacks/);
  store.saveTaste({ rules: "", learned: [], learning: false });
  await writeNextPart(id, "Stop describing so much", 500, () => {});
  assert.deepEqual(store.getTaste().learned, []);
});

test("only wishes and real edits are worth asking about", () => {
  for (const text of ["too slow", "I like dialogue", "stop describing"]) assert.equal(hopefuls(text), text);
  for (const text of ["He opens the door", "", "x like ".repeat(200)]) assert.equal(hopefuls(text), "");
  assert.equal(hopefuls("Mara runs. More dialogue please! He falls."), "More dialogue please!");
  assert.equal(changedText("One.\nTwo.", "One.\nTwo!"), null);
  assert.deepEqual(changedText(`Same.\n${"a".repeat(50)}`, "Same."), { before: "a".repeat(50), after: "" });
});

test("a scene that stops after a line gets one push, an answer doesn't", async () => {
  useOllama("terse:latest");
  store.saveTaste({ rules: "", learned: [], learning: false });
  installed.push("terse:latest");
  const id = store.saveStory(null, { title: "T", promptId: null, characterIds: [], showPictures: 0 });
  await writeNextPart(id, "Who is she?", 500, () => {});
  assert.ok(!store.getStory(id)!.parts[0].text.includes("Line 5"));
  store.deletePart(store.getStory(id)!.parts[0].id);
  await writeNextPart(id, "She leaves", 500, () => {});
  assert.match(store.getStory(id)!.parts[0].text, /Line 1 of the test reply\.\n\nThe caf[^]*Line 11/);
});

test("a character for every story is sent without being picked", async () => {
  useOllama("writer");
  const him = { name: "Rowan Pike", description: "The male lead.", personality: "", appearance: "" };
  const id = store.saveCharacter(null, { ...him, everywhere: 1 });
  const chat = newStory();
  const system = () => JSON.stringify(seen.filter((s) => s.url === "/api/chat" && !s.body.format).at(-1)!.body);
  await writeNextPart(chat, "He opens the door", 500, () => {});
  assert.match(system(), /Rowan Pike/);
  store.saveCharacter(id, { ...him, everywhere: 0 });
  await writeNextPart(chat, "He opens the door", 500, () => {});
  assert.doesNotMatch(system(), /## Rowan Pike/);
});

test("a selected passage is rewritten in place, with the space around it kept", async () => {
  useOllama("writer");
  const id = newStory();
  await writeNextPart(id, "", 200, () => {});
  const [part] = store.getStory(id)!.parts;
  const text = "He waited.\n\nShe ran. She fell.\n\nNight came.";
  const { signal } = new AbortController();
  const passage = await rewritePassage(part.id, text, 10, 32, "Make it shorter", signal);
  assert.match(passage, /^\n\nThe caf\u00e9 lamp[\s\S]*\S\n\n$/);
  const asked = (seen.at(-1)!.body.messages as { content: string }[])[0].content;
  assert.match(asked, /BEFORE THE PASSAGE\n\nHe waited\.\n\n# THE PASSAGE\n\nShe ran\. She fell\.\n\n# AFTER THE PASSAGE\n\nNight came\.[\s\S]*Make it shorter/);
  assert.equal(store.getPart(part.id)!.text, part.text, "nothing is saved");
  await assert.rejects(rewritePassage(part.id, text, 10, 12, "x", signal), /Select some text/);
  await assert.rejects(rewritePassage(part.id, "x".repeat(7000), 0, 7000, "x", signal), /too much/);
  await assert.rejects(rewritePassage(part.id, text, 0, 10, "x", AbortSignal.abort()));
});

test("Ollama is started with compressed chat memory, unless its owner chose otherwise", () => {
  assert.deepEqual(ollamaEnv({ NODE_ENV: "test", PATH: "x" }), { NODE_ENV: "test", PATH: "x", OLLAMA_KV_CACHE_TYPE: "q8_0" });
  assert.equal(ollamaEnv({ NODE_ENV: "test", OLLAMA_KV_CACHE_TYPE: "f16" }).OLLAMA_KV_CACHE_TYPE, "f16");
});

test("creativity reaches the model, and the middle setting sends nothing", async () => {
  const optionsFor = async (creativity: number) => {
    const id = store.saveStory(null, { title: "T", promptId: null, characterIds: [], showPictures: 0, creativity });
    const from = seen.length;
    await writeNextPart(id, "Go", 200, () => {});
    return seen.slice(from).find(({ body }) => body.messages && !body.format)!.body;
  };
  useOllama("writer:latest");
  const bold = (await optionsFor(5)).options as Record<string, number>;
  assert.deepEqual([bold.temperature, bold.min_p], [1.2, 0.05]);
  assert.equal("temperature" in ((await optionsFor(3)).options as object), false);
  use("normal");
  assert.equal((await optionsFor(1)).temperature, 0.4);
  assert.equal("temperature" in (await optionsFor(3)), false);
});

test("ideas see the whole chat, skip earlier ones and change nothing in it", async () => {
  useOllama("writer:latest");
  const id = newStory();
  await assert.rejects(suggestIdeas(id, [], new AbortController().signal), /first scene/);
  store.addPart(id, { instruction: "Start", text: "The harbor was dark.", cost: 0, costExact: 1 });
  const before = store.getStory(id);
  const ideas = await suggestIdeas(id, ["A storm hits."], new AbortController().signal);
  assert.deepEqual(ideas, ["Mara opens the hatch.", "The tide turns early.", "Tobin has the key."]);
  const { body } = seen.at(-1)!;
  const sent = JSON.stringify(body.messages);
  for (const text of [/Always past tense/, /The harbor was dark/, /A storm hits/]) assert.match(sent, text);
  assert.doesNotMatch(sent, /HOW TO REPLY/);
  assert.equal((body.options as Record<string, number>).temperature, 0.9);
  assert.deepEqual(store.getStory(id), before);
});

test("drops a repeated message or an announcement, but no story", () => {
  assert.equal(withoutPreamble("# MESSAGE: Mara quits.\n\nThe pot hisses."), "The pot hisses.");
  assert.equal(withoutPreamble("I understand. I'll write the scene. Here's my response:\n\n---\n\nShe quit."), "She quit.");
  for (const story of ["I'll tell you this:\n\nHe ran.", "Message: received.", "She read it.\n\n---\n\nHe ran."]) assert.equal(withoutPreamble(story), story);
});
