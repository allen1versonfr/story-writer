import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { askOnce } from "../src/lib/ai.ts";
import { cost, estimate } from "../src/lib/cost.ts";
import { DEFAULT_MODELS, KNOWN_ONLINE, providerOf, PROVIDERS, thinkingRoom } from "../src/lib/models.ts";
import type { ModelSettings } from "../src/lib/types.ts";

const [grok, oathbreaker] = PROVIDERS.map(
  ({ baseUrl, model }): ModelSettings => ({ ...DEFAULT_MODELS.writing, ...KNOWN_ONLINE[model], service: "online", baseUrl, model, apiKey: "k", fallback: "" }),
);
const schema = { type: "object", properties: { ideas: { type: "array" } } };
const realFetch = globalThis.fetch;
afterEach(() => void (globalThis.fetch = realFetch));

/** Answers like Oathbreaker: thinking first, in its own field, then the reply. */
async function ask(settings: ModelSettings) {
  let sent: { url: string; body: Record<string, unknown> } | undefined;
  globalThis.fetch = async (url, init) => {
    sent = { url: String(url), body: JSON.parse(String(init!.body)) };
    const events = [
      { choices: [{ delta: { reasoning_content: "Let me {think}." } }] },
      { choices: [{ delta: { content: '{"ideas":["Mara runs."]}' }, finish_reason: "stop" }] },
      { choices: [], usage: { prompt_tokens: 1000, completion_tokens: 500 } },
    ];
    return new Response([": waiting", ...events.map((event) => `data: ${JSON.stringify(event)}`), "data: [DONE]", ""].join("\n\n"));
  };
  const reply = await askOnce(settings, { role: "user", content: "Ideas?" }, 80, new AbortController().signal, schema);
  return { ...sent!, reply };
}

test("Oathbreaker gets room to think, the wanted fields, and only request fields it accepts", async () => {
  const { url, body, reply } = await ask(oathbreaker);
  assert.equal(url, "https://oathbreaker.ai/v1/chat/completions");
  assert.equal(body.max_completion_tokens, 4080);
  assert.equal(body.reasoning_effort, "low");
  assert.deepEqual(body.response_format, { type: "json_schema", json_schema: { name: "answer", schema } });
  // It refuses a request with any other field.
  const accepted = ["model", "messages", "max_completion_tokens", "temperature", "stream", "stream_options", "reasoning_effort", "response_format"];
  assert.deepEqual(Object.keys(body).filter((name) => !accepted.includes(name)), []);
  assert.deepEqual(reply.json, { ideas: ["Mara runs."] });
  assert.ok(Math.abs(reply.cost - (1000 * 0.4 + 500 * 1.2) / 1e6) < 1e-12);
});

test("Grok without thinking is asked exactly as before", async () => {
  const { body } = await ask(grok);
  assert.equal(body.max_completion_tokens, 80);
  assert.equal("response_format" in body, false);
});

test("thinking room follows the setting, and off still means a little at Oathbreaker", () => {
  assert.equal(thinkingRoom({ ...oathbreaker, reasoning: "none" }), 4000);
  assert.equal(thinkingRoom({ ...grok, reasoning: "high" }), 16_000);
  assert.equal(thinkingRoom({ ...oathbreaker, service: "server" }), 0);
});

test("the most a reply can cost includes thinking, and only xAI doubles long prompts", () => {
  const { most } = estimate(oathbreaker, "a".repeat(4000), 1000);
  assert.ok(Math.abs(most - (1000 * 0.4 + 6000 * 1.2) / 1e6) < 1e-12);
  assert.ok(Math.abs(cost(oathbreaker, 300_000, 0) - 0.12) < 1e-12);
});

test("every listed model belongs to a service, and addresses are matched whole", () => {
  for (const name of Object.keys(KNOWN_ONLINE)) assert.equal(PROVIDERS.filter((p) => name.startsWith(p.prefix)).length, 1, name);
  assert.equal(providerOf("https://oathbreaker.ai/v1/")?.model, oathbreaker.model);
  for (const other of ["https://oathbreaker.ai.example.com/v1", "http://oathbreaker.ai/v1", "", "nonsense"]) assert.equal(providerOf(other), undefined);
});
