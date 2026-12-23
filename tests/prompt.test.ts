import assert from "node:assert/strict";
import { test } from "node:test";
import { estimateTokens } from "../src/lib/cost.ts";
import { chatTitle } from "../src/lib/chat-title.ts";
import { buildPrompt as build, promptText, type PromptInput } from "../src/lib/prompt.ts";

const buildPrompt = (input: Omit<PromptInput, "context">) => promptText(build({ ...input, context: 8192 }));
const mara = { name: "Mara", description: "A lighthouse keeper", personality: "Dry, patient", appearance: "Grey braid" };

test("sends rules, characters, story and instruction, in that order", () => {
  const prompt = buildPrompt({
    masterPrompt: { body: "Past tense only." },
    characters: [mara, { name: "Tobin", description: "", personality: "", appearance: "" }],
    parts: [{ instruction: "Begin.", text: "First part." }, { instruction: "", text: "Second part." }],
    instruction: "A ship arrives.",
    words: 500,
  });
  const order = ["Past tense only.", "Mara", "Grey braid", "Dry, patient", "Tobin", "Begin.", "First part.", "Second part.", "A ship arrives."];
  const positions = order.map((piece) => prompt.indexOf(piece));
  assert.ok(positions.every((p) => p >= 0));
  assert.deepEqual(positions, [...positions].sort((a, b) => a - b));
});

test("leaves out empty sections and fields", () => {
  const prompt = buildPrompt({ masterPrompt: null, characters: [{ ...mara, description: " " }], parts: [], instruction: "", words: 500 });
  assert.doesNotMatch(prompt, /# AI|Description:/);
  const bare = build({ masterPrompt: null, characters: [], parts: [], instruction: "", words: 500, context: 8192 });
  assert.equal(bare.system, "");
  assert.match(prompt, /Write the opening of the story/);
});

test("an empty instruction continues a started story", () => {
  const prompt = buildPrompt({ masterPrompt: null, characters: [], parts: [{ instruction: "", text: "Begun." }], instruction: "  ", words: 500 });
  assert.match(prompt, /Continue the story from where it stops/);
});

test("a story too long for the model loses its oldest text, never the rules, characters or instruction", () => {
  const parts = Array.from({ length: 60 }, (_, i) => ({ instruction: `Do ${i}.`, text: `Part ${i} begins. ${"The sea kept on. ".repeat(40)}` }));
  const input = { masterPrompt: { body: "Past tense only." }, characters: [mara], parts, instruction: "A ship arrives.", words: 1000 };
  const prompt = build({ ...input, context: 8192 });
  const text = promptText(prompt);
  for (const piece of ["Past tense only.", "Grey braid", "Part 59 begins.", "A ship arrives.", "beginning of this chat is left out"]) assert.ok(text.includes(piece), piece);
  assert.ok(!text.includes("Part 0 begins."));
  assert.ok(estimateTokens(text) + 2000 <= 8192);
  assert.ok(prompt.wordsSent > 2000 && prompt.wordsSent < prompt.wordsTotal);
  assert.equal(prompt.tooLong, false);
  assert.equal(build({ ...input, context: 200_000 }).wordsSent, prompt.wordsTotal);
  assert.equal(build({ ...input, masterPrompt: { body: "Rule. ".repeat(6000) }, context: 8192 }).tooLong, true);
});

test("earlier turns are sent as a conversation that always opens with the user", () => {
  const parts = Array.from({ length: 40 }, (_, i) => ({ instruction: i % 2 ? `Do ${i}.` : "", text: "The sea kept on. ".repeat(60) }));
  for (const context of [4096, 8192, 100_000]) {
    const { turns } = build({ masterPrompt: null, characters: [], parts, instruction: "Go", words: 500, context });
    assert.ok(turns.every((turn, i) => turn.role === (i % 2 ? "assistant" : "user") && turn.content.trim()));
    assert.equal(turns.length % 2, 1);
  }
});

test("a chat is named after its first message, or its cast", () => {
  assert.equal(chatTitle("  The pier\nat night", []), "The pier");
  assert.equal(chatTitle("", ["Mara", "Tobin"]), "Mara and Tobin");
  assert.equal(chatTitle(" ", []), "Untitled chat");
  assert.equal(chatTitle("### Ben Oar (40)", []), "Ben Oar (40)");
  const long = chatTitle("Mara walks out onto the pier, holding the lantern, while the storm rolls in from the west", []);
  assert.ok(long.length <= 63 && long.startsWith("Mara walks") && /\w\.\.\.$/.test(long), long);
});

test("world facts are sent only when their words come up, and never move the rules", () => {
  const facts = [
    { id: 1, name: "The Ash Guild", keys: "guild, Ash", body: "Smugglers." },
    { id: 2, name: "Port Verrin", keys: "", body: "Always foggy." },
    { id: 3, name: "Long", keys: "guild", body: "x ".repeat(5000) },
  ];
  const ask = (instruction: string, parts: { instruction: string; text: string }[] = []) =>
    build({ masterPrompt: { body: "Rules" }, characters: [], facts, parts, instruction, words: 500, context: 8192 });
  assert.deepEqual(ask("She washes ashes off").factNames, []);
  assert.deepEqual(ask("The GUILD arrives").factNames, ["The Ash Guild"], "what doesn't fit is left out");
  const both = ask("Ash waits", [{ instruction: "", text: "They reached port  Verrin." }]);
  assert.deepEqual(both.factNames, ["The Ash Guild", "Port Verrin"]);
  assert.match(both.turns.at(-1)!.content, /Always foggy/);
  assert.equal(both.system, ask("Nothing").system);
  assert.deepEqual(ask("Go", [{ instruction: "", text: "The guild" }, { instruction: "", text: "a" }, { instruction: "", text: "b" }]).factNames, []);
});
