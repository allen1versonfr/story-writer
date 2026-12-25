import { thinkingRoom } from "./models.ts";
import type { Usage } from "./ai.ts";
import type { ModelSettings } from "./types.ts";

const LONG_PROMPT = 200_000;

type Prices = Pick<ModelSettings, "model" | "service" | "priceIn" | "priceOut">;
type Thinker = Prices & Pick<ModelSettings, "baseUrl" | "reasoning">;

/** Rough count: about 4 English characters to a token, and one token for each character of other scripts. */
export function estimateTokens(text: string): number {
  let other = 0;
  for (const char of text) if (char > "\u024f" && !/[\u2010-\u2026]/.test(char)) other++;
  return Math.ceil((text.length - other) / 4 + other);
}

/** Leaves room above the requested length so a reply rarely stops mid-sentence, but not so much that the chat is crowded out. */
export const maxReplyTokens = (words: number) => Math.min(words * 2, Math.ceil(words * 1.35) + 2000);

export function cost(prices: Prices, tokensIn: number, tokensOut: number): number {
  if (prices.service !== "online") return 0;
  // xAI bills the whole request at double rates once the prompt is this long.
  const rate = prices.model.startsWith("grok-") && tokensIn >= LONG_PROMPT ? 2 : 1;
  return (rate * (tokensIn * prices.priceIn + tokensOut * prices.priceOut)) / 1_000_000;
}

/** most also counts all the thinking the model has room for. */
export function estimate(prices: Thinker, prompt: string, words: number) {
  const tokensIn = estimateTokens(prompt);
  return {
    likely: cost(prices, tokensIn, Math.ceil(words * 1.35)),
    most: cost(prices, tokensIn, maxReplyTokens(words) + thinkingRoom(prices)),
  };
}

/** Choosing pictures for a reply and learning from the message: a few short questions about it. */
export const estimateExtras = (prices: Prices, words: number) => cost(prices, 3 * Math.ceil(words * 1.35) + 2200, 340);

export function actualCost(settings: Prices, guessIn: number, text: string, usage?: Usage) {
  if (settings.service !== "online") return { cost: 0, costExact: 1 };
  // xAI reports the cost itself, in ten-billionths of a dollar.
  if (usage?.cost_in_usd_ticks != null) return { cost: usage.cost_in_usd_ticks / 1e10, costExact: 1 };
  const tokensIn = usage?.prompt_tokens ?? guessIn;
  // Some services leave thinking out of completion_tokens but count it in total_tokens.
  const tokensOut = usage
    ? Math.max(usage.completion_tokens, (usage.total_tokens ?? 0) - usage.prompt_tokens)
    : estimateTokens(text);
  return { cost: cost(settings, tokensIn, tokensOut), costExact: 0 };
}

export function dollars(amount: number): string {
  if (amount > 0 && amount < 0.0001) return "under $0.0001";
  return `$${amount.toFixed(amount === 0 || amount >= 1 ? 2 : 4)}`;
}

/** How many photos the appearance is written from. The rest of a big folder still gets labels. */
export const MAX_DESCRIBED = 24;

/** Up to MAX_DESCRIBED photos, spread evenly over the folder. */
export const pickPhotos = <T>(photos: T[]): T[] =>
  photos.length <= MAX_DESCRIBED
    ? photos
    : Array.from({ length: MAX_DESCRIBED }, (_, i) => photos[Math.floor((i * photos.length) / MAX_DESCRIBED)]);

/** The most tokens one picture used in an older copy of xAI's guide. The current docs give no number. */
export const PHOTO_TOKENS = 1792;

/** A cautious estimate: most pictures should cost less than this. A video counts as several new photos. */
export const estimateAnalysis = (prices: Prices, newPhotos: number, allPhotos: number) =>
  newPhotos * cost(prices, PHOTO_TOKENS + 700, 600) +
  (allPhotos > 1 ? cost(prices, Math.min(allPhotos, MAX_DESCRIBED) * 400 + 700, 700) : 0);
