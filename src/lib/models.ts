import type { AiSettings, ModelSettings, Service } from "./types.ts";

/** Download sizes in GB, read from the model registries on 22 December 2026. */
export const DOWNLOAD_GB: Record<string, number> = {
  "hf.co/bartowski/TheDrummer_Cydonia-24B-v4.3-GGUF:IQ4_XS": 12.8,
  "hf.co/bartowski/TheDrummer_Cydonia-24B-v4.3-GGUF:IQ3_XS": 9.9,
  "hf.co/bartowski/TheDrummer_Rocinante-X-12B-v1-GGUF:Q4_K_M": 7.5,
  "qwen3.8:27b": 17.7,
  "qwen3.5:9b": 6.6,
};

/** xAI's listed prices in dollars per million tokens, checked 22 December 2026 at docs.x.ai/developers/models. */
export const KNOWN_ONLINE: Record<string, Pick<ModelSettings, "priceIn" | "priceOut" | "reasoning" | "context">> = {
  "grok-4.3": { priceIn: 1.25, priceOut: 2.5, reasoning: "none", context: 1_000_000 },
  "grok-4.7": { priceIn: 2, priceOut: 6, reasoning: "", context: 500_000 },
};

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
