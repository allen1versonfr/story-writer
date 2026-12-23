import type { Taste } from "./types.ts";

export const MAX_LEARNED = 20;
export const NO_TASTE: Taste = { rules: "", looks: "", learned: [], learning: true };

/** What the writer is told about this reader, or "" when there is nothing yet. */
export function tasteText({ rules, learned }: Pick<Taste, "rules" | "learned">): string {
  return [
    rules.trim() && `# THE READER'S RULES\n\nFollow these in every reply. They come before everything above.\n\n${rules.trim()}`,
    learned.length > 0 &&
      `# WHAT THIS READER LIKES\n\nPicked up from earlier messages. Where two disagree, follow the later one, and the rules come first.\n\n${learned.map((line) => `- ${line}`).join("\n")}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

const key = (line: string) => line.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Adds something learned at the end, once. The oldest makes room when the list is full. */
export const withLesson = (learned: string[], lesson: string) =>
  [...learned.filter((line) => key(line) !== key(lesson)), lesson].slice(-MAX_LEARNED);
