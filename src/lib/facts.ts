import { estimateTokens } from "./cost.ts";
import type { Fact } from "./types.ts";

/** The words that bring a fact up. Without any, its name does. */
const keysOf = ({ keys, name }: Pick<Fact, "keys" | "name">) => {
  const some = keys.split(/[,\n]/).map((key) => key.trim()).filter(Boolean);
  return some.length > 0 ? some : [name.trim()];
};

/** Whole words only, so "Ash" doesn't come up with "ashes" or "wash". */
function mentions(text: string, fact: Fact): boolean {
  return keysOf(fact).some((key) => {
    const plain = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
    return new RegExp(`(?<![\\p{L}\\p{N}])${plain}(?![\\p{L}\\p{N}])`, "iu").test(text);
  });
}

/** The facts whose words come up, those in the new message first, as many as fit. */
export function factsFor(facts: Fact[], message: string, recent: string, tokens: number): Fact[] {
  const now = facts.filter((fact) => mentions(message, fact));
  const lately = facts.filter((fact) => !now.includes(fact) && mentions(recent, fact));
  let left = tokens;
  return [...now, ...lately].filter((fact) => {
    const size = estimateTokens(fact.body) + 10;
    if (size > left) return false;
    left -= size;
    return true;
  });
}
