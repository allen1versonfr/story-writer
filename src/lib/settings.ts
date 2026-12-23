import type { ModelSettings, PublicModel, Service } from "./types.ts";

const onOwnNetwork = (url: URL) =>
  /^(localhost|127\.0\.0\.1|\[::1\]|10\..+|192\.168\..+|172\.(1[6-9]|2\d|3[01])\..+|.+\.local)$/.test(url.hostname);

/** Checks the form's values. A blank key keeps the saved one, unless the address now points somewhere else. */
export function nextModel(saved: ModelSettings, form: ModelSettings): ModelSettings {
  if (!(["ollama", "server", "online"] satisfies Service[]).includes(form.service)) throw new Error("Pick a service.");
  if (!URL.canParse(form.baseUrl)) throw new Error("The address must be a full web address.");
  const url = new URL(form.baseUrl);
  const plainAllowed = url.protocol === "http:" && onOwnNetwork(url) && form.service !== "online";
  if (url.protocol !== "https:" && !plainAllowed) {
    throw new Error("The address must start with https://, unless the model runs on your own computer or network.");
  }
  if (!form.model) throw new Error("Enter a model name.");
  if (!Number.isInteger(form.context) || form.context < 2048) throw new Error("Memory must be at least 2048 tokens.");
  const online = form.service === "online";
  if (online && ![form.priceIn, form.priceOut].every((price) => Number.isFinite(price) && price >= 0)) {
    throw new Error("Prices must be 0 or more.");
  }
  const sameService = new URL(saved.baseUrl).origin === url.origin;
  return {
    ...form,
    // Ollama's own API sits at the root, but people often paste its OpenAI-style address.
    baseUrl: form.baseUrl.replace(/\/+$/, "").replace(form.service === "ollama" ? /\/(v1|api)$/ : /$^/, ""),
    apiKey: online ? form.apiKey || (sameService ? saved.apiKey : "") : "",
    reasoning: online ? form.reasoning : "",
    fallback: form.service === "ollama" ? form.fallback : "",
    priceIn: online ? form.priceIn : 0,
    priceOut: online ? form.priceOut : 0,
  };
}

export const publicModel = ({ apiKey, ...rest }: ModelSettings): PublicModel => ({ ...rest, hasKey: apiKey !== "" });
