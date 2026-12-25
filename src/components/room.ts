"use client";

import type { Role } from "@/lib/types";

export type RoomState = { checking: boolean; warning: string };

/** Someone who said to go ahead isn't asked again for an hour, although Ollama unloads its model after five idle minutes. */
const TRUST_MS = 60 * 60_000;

const NOTHING: RoomState = { checking: false, warning: "" };
let state = NOTHING;
let trustedUntil = 0;
let busy = false;
let answer: ((goAhead: boolean) => void) | null = null;
const listeners = new Set<() => void>();

function show(next: RoomState) {
  state = next;
  listeners.forEach((listener) => listener());
}

/** Asks first when loading a model would strain the computer. False means don't start. A failed check never gets in the way. */
export async function hasRoom(role: Role): Promise<boolean> {
  // A second press while the first is being checked would start the same thing twice.
  if (busy) return false;
  if (Date.now() < trustedUntil) return true;
  busy = true;
  // A loaded model answers at once, so this only shows for the slower look at the graphics card.
  const slow = setTimeout(() => show({ checking: true, warning: "" }), 400);
  try {
    const warning = await fetch(`/api/memory?role=${role}`, { signal: AbortSignal.timeout(15_000) })
      .then((response) => response.json())
      .then((body: { warning?: string }) => body.warning ?? "")
      .catch(() => "");
    clearTimeout(slow);
    if (!warning) return true;
    const goAhead = await new Promise<boolean>((resolve) => {
      answer = resolve;
      show({ checking: false, warning });
    });
    if (goAhead) trustedUntil = Date.now() + TRUST_MS;
    return goAhead;
  } finally {
    clearTimeout(slow);
    busy = false;
    answer = null;
    show(NOTHING);
  }
}

export const answerRoom = (goAhead: boolean) => answer?.(goAhead);
export const readRoom = () => state;
export const emptyRoom = () => NOTHING;
export function watchRoom(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
