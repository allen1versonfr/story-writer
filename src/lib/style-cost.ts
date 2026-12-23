import { cost, estimateTokens } from "./cost.ts";
import { chunksOf } from "./style.ts";
import type { ModelSettings } from "./types.ts";

/** What reading this would cost online. */
export function estimateLearning(settings: Pick<ModelSettings, "model" | "service" | "priceIn" | "priceOut">, stories: string): number {
  const chunks = chunksOf(stories);
  return chunks.reduce((sum, chunk) => sum + cost(settings, estimateTokens(chunk) + 400, 400), chunks.length > 1 ? cost(settings, 2500, 400) : 0);
}
