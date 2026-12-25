import { createServer, type IncomingHttpHeaders, type ServerResponse } from "node:http";

export type Seen = { url: string; headers: IncomingHttpHeaders; body: Record<string, unknown> };

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const words = (i: number) => (i === 0 ? "The caf\u00e9 lamp burned low. " : `Line ${i} of the test reply. `);

async function ollamaChat(body: Record<string, unknown>, response: ServerResponse, delay: number) {
  const send = (event: unknown) => response.write(`${JSON.stringify(event)}\n`);
  const wants = Object.keys((body.format as { properties?: object } | undefined)?.properties ?? {});
  const looks = { hair: "grey braid", style: "practical oilskins", marks: "none", eyes: "" };
  const whole = wants.includes("closest")
    ? { closest: [{ photo: 1, score: 9, paragraph: 1 }, { photo: 99, score: 9, paragraph: 1 }] }
    : wants.includes("place")
      ? { ...looks, place: "stormy pier", light: "outdoors, night", doing: "holding a lantern" }
      : wants.includes("hair") && looks;
  const asked = String((body.messages as { content: string }[]).at(-1)!.content);
  // Each note repeats how its passage starts, so tests can see what was read.
  const read = asked.split("PASSAGE:")[1]?.trim().split(/\s+/).slice(0, 3).join(" ");
  const notes = wants.includes("now")
    ? { facts: [`Noted: ${read}`], now: ["Mara has the lantern."] }
    : wants.includes("happened") && { happened: ["The merged start.", "The merged rest."] };
  const next = wants.includes("ideas") && { ideas: ["1. Mara opens the hatch.", "The tide turns early.", "Tobin has the key."] };
  // The guide repeats how the story starts, so tests can see what was read.
  const story = asked.split("STORY:")[1]?.trim().split(/\s+/).slice(0, 2).join(" ");
  const style = wants.includes("sentences") && { view: "", sentences: story ? `Write like ${story}.` : "Merged.", pace: "Move fast." };
  const checked = wants.includes("same_place") && { same_place: true, same_time: true };
  const sorted = next || style || notes || checked || wants.includes("kind") && { kind: "writing preference", instruction: "Avoid flashbacks." };
  if (whole || sorted) {
    await wait(delay * 4);
    send({ message: { content: JSON.stringify(whole || sorted) }, done: false });
    send({ message: { content: "" }, done: true, done_reason: "stop", prompt_eval_count: 900, eval_count: 40 });
    return response.end();
  }
  // Writes long enough, in paragraphs, to break the connection halfway.
  const novelist = body.model === "novelist:latest";
  // Writes about 200 words at a time, whatever it is asked for.
  const steady = body.model === "steady:latest";
  const lines = steady ? 34 : body.model === "terse:latest" && (body.messages as unknown[]).length < 3 ? 2 : novelist ? 130 : 12;
  for (let i = 0; i < lines; i++) {
    send({ message: { role: "assistant", content: words(i) + (novelist && i % 6 === 5 ? "\n\n" : "") }, done: false });
    await wait(delay);
  }
  send({ message: { content: "" }, done: true, done_reason: "stop", prompt_eval_count: 1000, eval_count: 100 });
  response.end();
}

/** A stand-in for Ollama and OpenAI-style services. For the latter, the model name picks how it behaves. */
export function fakeAi(seen: Seen[] = [], delay = 5, installed = ["writer:latest", "eyes:9b"]) {
  let loaded: string[] = [];
  return createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    const body = raw ? JSON.parse(raw) : {};
    const url = request.url!;
    if (url === "/api/tags") return response.end(JSON.stringify({ models: installed.map((name) => ({ name, size: 7.5e9 })) }));
    if (url === "/api/ps") return response.end(JSON.stringify({ models: loaded.map((name) => ({ name, size_vram: 5 * 2 ** 30 })) }));
    if (url === "/api/generate" && body.keep_alive === 0) {
      loaded = loaded.filter((name) => name !== body.model);
      return response.end("{}");
    }
    seen.push({ url, headers: request.headers, body });
    if (url === "/api/pull") {
      for (let done = 0; done <= 5e9; done += 1e9) {
        response.write(`${JSON.stringify({ status: "pulling", completed: done, total: 5e9 })}\n`);
        await wait(delay * 5);
      }
      installed.push(body.model);
      return response.end(`${JSON.stringify({ status: "success" })}\n`);
    }
    if (url === "/api/chat") loaded = [...new Set([...loaded, body.model])];
    if (url === "/api/chat") return ollamaChat(body, response, delay);
    if (body.model === "broke") {
      response.writeHead(403, { "Content-Type": "application/json" });
      return response.end(JSON.stringify({ error: `No credits left for ${request.headers.authorization}` }));
    }
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    const send = (event: unknown) => response.write(`data: ${JSON.stringify(event)}\n\n`);
    const count = body.model === "slow" ? 400 : 12;
    for (let i = 0; i < count && !response.destroyed; i++) {
      send({ choices: [{ delta: { content: words(i) } }] });
      if (body.model === "drops" && i === 3) return response.destroy();
      await wait(delay);
    }
    send({ choices: [{ delta: {}, finish_reason: "stop" }] });
    const usage = { prompt_tokens: 1000, completion_tokens: 100, total_tokens: 1300 };
    send({ choices: [], usage: body.model === "no-cost" ? usage : { ...usage, cost_in_usd_ticks: 123_000_000 } });
    response.end("data: [DONE]\n\n");
  });
}

if (import.meta.main) fakeAi([], 60, ["writer:latest", "novelist:latest", "eyes:9b"]).listen(3199, "127.0.0.1", () => console.log("Fake AI on 3199"));
