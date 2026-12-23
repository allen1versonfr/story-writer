const LISTS = [
  { href: "/vault", label: "Story prompts" },
  { href: "/prompts", label: "Master prompts" },
  { href: "/styles", label: "Writing styles" },
  { href: "/world", label: "World facts" },
];

/** The other lists in the vault, one tap away from each of them. */
export const otherLists = (current: string) => LISTS.filter((list) => list.href !== current);
