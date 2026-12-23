import type { Character } from "./types.ts";

/** Who is in a chat: the characters picked for it, and those that belong in every story. */
export const castOf = <T extends Pick<Character, "id" | "everywhere">>(characters: T[], picked: number[]) =>
  characters.filter((c) => c.everywhere === 1 || picked.includes(c.id));
