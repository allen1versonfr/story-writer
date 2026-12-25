import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { DEFAULT_MODELS } from "../src/lib/models.ts";
import { judge, loadWarning, readCard } from "../src/lib/room.ts";
import { fakeAi } from "./fake-ai.ts";

const GB = 2 ** 30;
const ai = fakeAi();
before(() => new Promise<void>((resolve) => void ai.listen(0, "127.0.0.1", resolve)));
after(() => ai.close());

test("a model that fits gives no warning", () => {
  const fit = judge("writer", 7.5e9, 16_384, { ram: 6 * GB, card: 10 * GB });
  assert.deepEqual(fit, { ok: true, label: "Fits your computer right now.", warning: "" });
});

test("low RAM warns even when the graphics card has room", () => {
  const { ok, warning } = judge("hf.co/someone/Writer-GGUF:Q4", 7.5e9, 16_384, { ram: 1.1 * GB, card: 12 * GB });
  assert.equal(ok, false);
  assert.match(warning, /^Only 1\.1 GB of RAM is free\. Loading Writer:Q4 now/);
});

test("a model too big for the free graphics memory says by how much", () => {
  const { label } = judge("writer", 12.8e9, 16_384, { ram: 9 * GB, card: 11 * GB });
  assert.equal(label, "Too big right now: it needs about 13.3 GB of graphics memory, and 11.0 GB is free.");
});

test("a longer memory for the chat counts too", () => {
  const free = { ram: 9 * GB, card: 9 * GB };
  assert.equal(judge("writer", 7.5e9, 16_384, free).ok, true);
  assert.equal(judge("writer", 7.5e9, 65_536, free).ok, false);
});

test("an unknown graphics card or model size is never guessed at", () => {
  assert.deepEqual(judge("writer", 7.5e9, 16_384, { ram: 9 * GB, card: null }), { ok: true, label: "", warning: "" });
  assert.equal(judge("writer", 0, 16_384, { ram: 9 * GB, card: GB }).ok, true);
  assert.equal(readCard("17163091968 5438259200"), 17163091968 - 5438259200);
  for (const odd of ["", "0 0", "17163091968 0", "Get-Counter : not found"]) assert.equal(readCard(odd), null);
});

test("nothing to warn about when the model is loaded, missing, or on another computer", async () => {
  const baseUrl = `http://127.0.0.1:${(ai.address() as AddressInfo).port}`;
  const settings = { ...DEFAULT_MODELS.writing, baseUrl, model: "writer", fallback: "" };
  await fetch(`${baseUrl}/api/chat`, { method: "POST", body: JSON.stringify({ model: "writer:latest", messages: [{ content: "Hi" }] }) }).then((r) => r.text());
  assert.equal(await loadWarning(settings), "");
  assert.equal(await loadWarning({ ...settings, model: "nowhere" }), "");
  assert.equal(await loadWarning({ ...settings, baseUrl: "http://192.168.1.9:11434" }), "");
  assert.equal(await loadWarning({ ...settings, service: "online" }), "");
});
