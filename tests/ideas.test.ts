import assert from "node:assert/strict";
import { test } from "node:test";
import { branchTitle } from "../src/lib/chat-title.ts";
import { levelOf, temperatureOf } from "../src/lib/creativity.ts";
import { readIdeas } from "../src/lib/ideas.ts";
import { spoken } from "../src/lib/speech.ts";

test("creativity leaves the model alone in the middle and copes with odd values", () => {
  assert.deepEqual([1, 2, 3, 4, 5].map(temperatureOf), [0.4, 0.6, undefined, 1, 1.2]);
  assert.deepEqual([temperatureOf(NaN), temperatureOf(99), temperatureOf(-4)], [undefined, 1.2, 0.4]);
  assert.equal(levelOf(5).name, "Surprising");
});

test("ideas lose their numbering, repeats and anything that isn't text", () => {
  assert.deepEqual(readIdeas({ ideas: ["1. A door opens.", "- A door opens.", 4, " ", "He runs."] }), ["A door opens.", "He runs."]);
  assert.deepEqual(readIdeas({ ideas: ["He rushes there,", "She hides", '"Run!"'] }), ["He rushes there.", "She hides.", '"Run!"']);
  assert.deepEqual([readIdeas(null), readIdeas({ ideas: "none" })], [[], []]);
});

test("a branch gets the next free number, also when it comes from a branch", () => {
  assert.equal(branchTitle("Harbor", ["Harbor"]), "Harbor (branch 1)");
  assert.equal(branchTitle("Harbor (branch 1)", ["Harbor", "Harbor (branch 1)"]), "Harbor (branch 2)");
});

test("speech comes in short pieces that leave no words out", () => {
  const long = `${"word ".repeat(120).trim()}.`;
  const text = `*Rain* fell. "Who's there?" she said.\n\n***\n\n${long}\n\nNo full stop`;
  const pieces = spoken(text);
  assert.ok(pieces.every((piece) => piece.length <= 220));
  assert.equal(pieces[0], `Rain fell. "Who's there?" she said.`);
  assert.equal(pieces.join(" "), `Rain fell. "Who's there?" she said. ${long} No full stop`);
});
