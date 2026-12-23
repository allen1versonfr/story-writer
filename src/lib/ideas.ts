import type { Message } from "./ai.ts";
import type { Prompt } from "./prompt.ts";

export const IDEA_WORDS = 120;

export const IDEAS_SCHEMA = {
  type: "object",
  properties: { ideas: { type: "array", items: { type: "string" }, minItems: 3, maxItems: 3 } },
  required: ["ideas"],
};

const ask = (seen: string[]) =>
  `Don't write the next scene yet. Suggest three different things that could happen next in this story. Each is one sentence of at most 30 words, names who does what, follows from the last scene and fits the rules and characters. Make one follow the way things are going, one raise the stakes and one take a turn nobody expects.${
    seen.length > 0 ? `\n\nDon't suggest these again:\n${seen.map((idea) => `- ${idea}`).join("\n")}` : ""
  }\n\nReply only with JSON: {"ideas": ["...", "...", "..."]}`;

/** The chat as the writer sees it, with a question in place of the next message. */
export const ideaMessages = ({ system, turns }: Prompt, seen: string[]): Message[] => [
  ...(system ? [{ role: "system" as const, content: system }] : []),
  ...turns.slice(0, -1),
  { role: "user", content: ask(seen) },
];

/** Small models sometimes end on a comma, or on nothing. */
const finished = (idea: string) => (/[.!?\u2026]["'\u201d\u2019]?$/.test(idea) ? idea : `${idea.replace(/[\s,;:]+$/, "")}.`);

export function readIdeas(reply: unknown): string[] {
  const ideas = (reply as { ideas?: unknown } | null)?.ideas;
  if (!Array.isArray(ideas)) return [];
  const clean = ideas.filter((idea) => typeof idea === "string").map((idea) => idea.replace(/^\s*(\d+[.)]|[-*])\s*/, "").trim()).filter(Boolean).map(finished);
  return [...new Set(clean)].slice(0, 3);
}
