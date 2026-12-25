import type { AiSettings, ModelSettings, Service } from "./types.ts";

/** Download sizes in GB, read from the model registries on 22 December 2026. */
export const DOWNLOAD_GB: Record<string, number> = {
  "hf.co/bartowski/TheDrummer_Cydonia-24B-v4.3-GGUF:IQ4_XS": 12.8,
  "hf.co/bartowski/TheDrummer_Cydonia-24B-v4.3-GGUF:IQ3_XS": 9.9,
  "hf.co/bartowski/TheDrummer_Rocinante-X-12B-v1-GGUF:Q4_K_M": 7.5,
  "qwen3.8:27b": 17.7,
  "qwen3.5:9b": 6.6,
};

type Known = Pick<ModelSettings, "priceIn" | "priceOut" | "reasoning" | "context"> & { /** Can't read photos. */ textOnly?: boolean };

const oath = (priceIn: number, priceOut: number, context: number): Known => ({ priceIn, priceOut, reasoning: "low", context });

/**
 * Listed prices in dollars per million tokens. xAI's were checked 22 December 2026 at docs.x.ai/developers/models,
 * Oathbreaker's 24 December 2026 at oathbreaker.ai/v1/models.
 */
export const KNOWN_ONLINE: Record<string, Known> = {
  "grok-4.3": { priceIn: 1.25, priceOut: 2.5, reasoning: "none", context: 1_000_000 },
  "grok-4.7": { priceIn: 2, priceOut: 6, reasoning: "", context: 500_000 },
  "oathbreaker-deepseek-v4.1-flash-1214": oath(0.4, 1.2, 524_288),
  "oathbreaker-deepseek-v4.1-flash": oath(0.4, 1.2, 524_288),
  "oathbreaker-deepseek-v4.1-flash-fast": oath(0.5, 1.5, 524_288),
  "oathbreaker-glm-5.4": oath(3, 4, 1_048_576),
  "oathbreaker-glm-5.3": { ...oath(3, 4, 1_048_576), textOnly: true },
  "oathbreaker-glm-5.3-flash": oath(0.4, 1.2, 1_048_576),
  "oathbreaker-kimi-k3.1-pro": oath(4.5, 7, 524_288),
  "oathbreaker-qwen4-35b-a3b": oath(0.16, 0.48, 524_288),
};

export type Provider = { name: string; baseUrl: string; /** How its model names start. */ prefix: string; model: string; keyHelp: string; alwaysThinks: boolean; /** Can be told which JSON fields to answer with. */ takesSchema: boolean };

/** Online services the app fills in by itself. */
export const PROVIDERS: Provider[] = [
  {
    name: "Grok (xAI)",
    baseUrl: "https://api.x.ai/v1",
    prefix: "grok-",
    model: "grok-4.3",
    keyHelp: "Make a key and add credits at console.x.ai to use Grok.",
    alwaysThinks: false,
    // xAI documents this too, but nobody has tried it from this app yet.
    takesSchema: false,
  },
  {
    name: "Oathbreaker (uncensored)",
    baseUrl: "https://oathbreaker.ai/v1",
    prefix: "oathbreaker-",
    model: "oathbreaker-deepseek-v4.1-flash-1214",
    keyHelp: "Make a key and add credits in your account at oathbreaker.ai.",
    alwaysThinks: true,
    takesSchema: true,
  },
];

export const providerOf = (baseUrl: string) =>
  PROVIDERS.find((provider) => URL.canParse(baseUrl) && new URL(baseUrl).origin === new URL(provider.baseUrl).origin);

/** Space for thinking, which online services take out of the reply's limit. Without it a short answer comes back empty. */
export function thinkingRoom({ service, baseUrl, reasoning }: Pick<ModelSettings, "service" | "baseUrl" | "reasoning">): number {
  if (service !== "online") return 0;
  if (reasoning === "none") return providerOf(baseUrl)?.alwaysThinks ? 4000 : 0;
  return reasoning === "low" ? 4000 : reasoning === "medium" ? 8000 : 16_000;
}

export const ONLINE_EXTRAS = { service: "online" as const, fallback: "", context: 500_000 };

const local = { apiKey: "", reasoning: "", priceIn: 0, priceOut: 0 };

export const DEFAULT_MODELS: AiSettings = {
  writing: {
    ...local,
    service: "ollama",
    baseUrl: "http://127.0.0.1:11434",
    // The 12.8 GB version leaves room for the story on a 16 GB graphics card; the common 14.3 GB one barely does.
    model: "hf.co/bartowski/TheDrummer_Cydonia-24B-v4.3-GGUF:IQ4_XS",
    fallback: "qwen3.8:27b",
    context: 16_384,
  },
  vision: {
    ...local,
    service: "ollama",
    baseUrl: "http://127.0.0.1:11434",
    model: "qwen3.5:9b",
    fallback: "",
    context: 8192,
  },
};

const CYDONIA = DEFAULT_MODELS.writing.model;

const ROCINANTE = "hf.co/bartowski/TheDrummer_Rocinante-X-12B-v1-GGUF:Q4_K_M";

/** Writing models to switch between in one press, all by the same maker. */
export const WRITING_PRESETS = [
  { name: "Best writing", about: "Cydonia 24B. Fills a 16 GB graphics card.", model: CYDONIA, fallback: "qwen3.8:27b" },
  {
    name: "Balanced",
    about: "A smaller Cydonia 24B. Leaves about 4 GB of a 16 GB graphics card free. Follows a story much better than the light one.",
    model: "hf.co/bartowski/TheDrummer_Cydonia-24B-v4.3-GGUF:IQ3_XS",
    fallback: ROCINANTE,
  },
  {
    name: "Light and fast",
    about: "Rocinante X 12B. Needs about 5 GB less graphics memory. Expect simpler writing.",
    model: ROCINANTE,
    // Keeps writing possible until the light model has been downloaded.
    fallback: CYDONIA,
  },
];

/** What the settings form fills in when the service changes. */
export const SERVICE_DEFAULTS: Record<Exclude<Service, "ollama">, Partial<ModelSettings>> = {
  server: { baseUrl: "http://127.0.0.1:8080/v1", model: "local", fallback: "" },
  online: { baseUrl: "https://api.x.ai/v1", model: "grok-4.3", fallback: "", ...KNOWN_ONLINE["grok-4.3"] },
};

export const shortName = (model: string) => model.replace(/^hf\.co\/[^/]+\//, "").replace(/-GGUF(?=:|$)/, "");
