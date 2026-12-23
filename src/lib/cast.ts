import type { Character } from "./types.ts";

type Member = Pick<Character, "id" | "everywhere" | "personality" | "alternates">;

/** Who is in a chat: the characters picked for it, and those that belong in every story, each with the personality they have there. */
export const castOf = <T extends Member>(characters: T[], picked: number[], personalities: Record<number, number> = {}): T[] =>
  characters
    .filter((c) => c.everywhere === 1 || picked.includes(c.id))
    .map((c) => {
      const other = c.alternates.find((a) => a.id === personalities[c.id]);
      return other ? { ...c, personality: other.notes } : c;
    });
