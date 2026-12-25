import { actualCost, estimateTokens, PHOTO_TOKENS } from "./cost.ts";
import { jsonLines } from "./ollama.ts";
import { providerOf, thinkingRoom } from "./models.ts";
import type { ModelSettings } from "./types.ts";

/** images are JPEGs in base64. */
export type Message = { role: "system" | "user" | "assistant"; content: string; images?: string[] };
export type Usage = {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens?: number;
  cost_in_usd_ticks?: number;
};
export type Finish = { usage?: Usage; reason?: string };

async function explain(response: Response, apiKey: string): Promise<string> {
  const body = await response.text();
  let detail = body;
  try {
    const json = JSON.parse(body);
    detail = json.error?.message ?? json.error ?? json.message ?? body;
  } catch {
    // Not JSON: show the text as it came.
  }
  detail = String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 400);
  if (apiKey) detail = detail.replaceAll(apiKey, "[your key]");
  return `The AI service refused the request (${response.status}). ${detail}`.trim();
}

function ollamaRequest(settings: ModelSettings, messages: Message[], maxTokens: number, schema?: object, temperature?: number) {
  return {
    path: "/api/chat",
    body: {
      model: settings.model,
      messages,
      stream: true,
      think: false,
      // Without these, Ollama quietly drops the start of a long prompt, master prompt included.
      truncate: false,
      shift: false,
      ...(schema && { format: schema }),
      // Judging and sorting should come out the same every time. Only stories need surprises.
      options: {
        num_ctx: settings.context,
        num_predict: maxTokens,
        ...(schema && { temperature: 0 }),
        ...(temperature !== undefined && { temperature, min_p: 0.05 }),
      },
    },
  };
}

function openAiRequest(settings: ModelSettings, messages: Message[], maxTokens: number, schema?: object, temperature?: number) {
  return {
    path: "/chat/completions",
    body: {
      model: settings.model,
      messages: messages.map(({ role, content, images }) => ({
        role,
        content: images
          ? [
              ...images.map((data) => ({ type: "image_url", image_url: { url: `data:image/jpeg;base64,${data}` } })),
              { type: "text", text: content },
            ]
          : content,
      })),
      stream: true,
      stream_options: { include_usage: true },
      max_completion_tokens: maxTokens + thinkingRoom(settings),
      ...(schema && providerOf(settings.baseUrl)?.takesSchema && { response_format: { type: "json_schema", json_schema: { name: "answer", schema } } }),
      ...(temperature !== undefined && { temperature }),
      ...(settings.reasoning && { reasoning_effort: settings.reasoning }),
    },
  };
}

/** Streams a reply from Ollama, or from any service that speaks the OpenAI chat completions format. */
export async function* streamReply(
  settings: ModelSettings,
  messages: Message[],
  maxTokens: number,
  signal: AbortSignal,
  schema?: object,
  /** Higher is more surprising. Left out, the model uses its own. */
  temperature?: number,
): AsyncGenerator<string, Finish> {
  const { path, body } =
    settings.service === "ollama"
      ? ollamaRequest(settings, messages, maxTokens, schema, temperature)
      : openAiRequest(settings, messages, maxTokens, schema, temperature);
  let response: Response;
  try {
    response = await fetch(`${settings.baseUrl}${path}`, {
      method: "POST",
      signal,
      headers: {
        "Content-Type": "application/json",
        ...(settings.apiKey && { Authorization: `Bearer ${settings.apiKey}` }),
      },
      body: JSON.stringify(body),
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new Error(`Couldn't reach ${new URL(settings.baseUrl).host}. Check that it's running and the address is right.`);
  }
  if (!response.ok || !response.body) throw new Error(await explain(response, settings.apiKey));
  const finish = yield* settings.service === "ollama" ? readOllama(response) : readOpenAi(response);
  if (!finish.reason) throw new Error("The connection to the AI service dropped before the reply finished.");
  return finish;
}

/** The JSON object in a reply, which some models wrap in other text. Null when there is none. */
export function findJson(text: string): unknown {
  try {
    return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
  } catch {
    return null;
  }
}

/** Asks one question, or a question at the end of a chat, and waits for the whole answer. The schema reaches Ollama and the services known to take one. */
export async function askOnce(
  settings: ModelSettings,
  message: Message | Message[],
  maxTokens: number,
  signal: AbortSignal,
  schema?: object,
  temperature?: number,
) {
  const messages = [message].flat();
  const reply = streamReply(settings, messages, maxTokens, signal, schema, temperature);
  let text = "";
  let next = await reply.next();
  for (; !next.done; next = await reply.next()) text += next.value;
  const guessIn = messages.reduce((sum, m) => sum + (m.images?.length ?? 0) * PHOTO_TOKENS + estimateTokens(m.content), 0);
  return { text: text.trim(), json: findJson(text), ...actualCost(settings, guessIn, text, next.value.usage) };
}

async function* readOllama(response: Response): AsyncGenerator<string, Finish> {
  for await (const event of jsonLines(response)) {
    if (event.error) throw new Error(`Ollama stopped: ${event.error}`);
    if (event.message?.content) yield event.message.content;
    if (event.done) {
      const usage = { prompt_tokens: event.prompt_eval_count ?? 0, completion_tokens: event.eval_count ?? 0 };
      return { reason: event.done_reason || "stop", usage };
    }
  }
  return {};
}

async function* readOpenAi(response: Response): AsyncGenerator<string, Finish> {
  const finish: Finish = {};
  let buffer = "";
  for await (const chunk of response.body!.pipeThrough(new TextDecoderStream())) {
    buffer += chunk;
    const lines = buffer.split("\n");
    buffer = lines.pop()!;
    for (const line of lines) {
      const data = line.startsWith("data:") ? line.slice(5).trim() : "";
      if (data === "[DONE]") return finish;
      if (!data) continue;
      const event = JSON.parse(data);
      if (event.error) throw new Error(`The AI service stopped: ${event.error.message ?? event.error}`);
      if (event.usage) finish.usage = event.usage;
      const choice = event.choices?.[0];
      if (choice?.finish_reason) finish.reason = choice.finish_reason;
      if (choice?.delta?.content) yield choice.delta.content;
    }
  }
  return finish;
}
