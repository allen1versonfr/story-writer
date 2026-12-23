"use client";

import { useSyncExternalStore } from "react";
import type { WriteEvent } from "@/app/api/write/route";
import type { Run } from "@/lib/generate";
import type { Picture } from "@/lib/types";
import { postLines } from "./postLines";

export type LiveReply = {
  status: "writing" | "done" | "failed";
  message: string;
  text: string;
  pictures: Picture[];
  note: string;
  error: string;
  partId: number | null;
  /** The reply this one takes the place of, when trying again. */
  replaces?: number;
  /** The connection broke and the page is trying to catch up. The app itself keeps writing. */
  reconnecting: boolean;
};

// Kept outside the components, so a reply carries on arriving while another chat is open.
let replies: ReadonlyMap<number, LiveReply> = new Map();
const listeners = new Set<() => void>();

function update(chatId: number, change: Partial<LiveReply>) {
  const before = replies.get(chatId);
  if (!before) return;
  replies = new Map(replies).set(chatId, { ...before, ...change });
  listeners.forEach((listener) => listener());
}

function handle(chatId: number, event: WriteEvent) {
  if ("text" in event) update(chatId, { text: (replies.get(chatId)?.text ?? "") + event.text });
  else if ("saved" in event) update(chatId, { partId: event.saved });
  else if ("picture" in event) update(chatId, { pictures: [...(replies.get(chatId)?.pictures ?? []), event.picture] });
  else if ("error" in event) update(chatId, { status: "failed", error: event.error });
  else {
    const { partId, note } = event.done;
    update(chatId, { status: partId === null ? "failed" : "done", partId, note });
  }
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The app sends something at least every ten seconds, so a longer silence means the connection is gone. */
const SILENCE_MS = 25_000;

async function askRun(chatId: number, run?: string): Promise<Run | null> {
  const response = await fetch(`/api/write?chat=${chatId}${run ? `&run=${run}` : ""}`, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error();
  return (await response.json()).run;
}

/** Follows a reply by asking for it again and again, which survives a locked phone or a dropped connection. */
async function catchUp(chatId: number, id: string) {
  for (;;) {
    const run = await askRun(chatId, id).catch(() => undefined);
    if (run === undefined) update(chatId, { reconnecting: true });
    else if (run === null) {
      return update(chatId, {
        status: "failed",
        reconnecting: false,
        error: "The connection dropped and that reply can't be found. Check the chat before sending it again.",
      });
    } else {
      update(chatId, { text: run.text, pictures: run.pictures, partId: run.partId, reconnecting: false });
      if (run.end) return handle(chatId, run.end);
    }
    await wait(1500);
  }
}

function begin(chatId: number, message: string, replaces?: number) {
  replies = new Map(replies).set(chatId, {
    status: "writing", message, text: "", pictures: [], note: "", error: "", partId: null, replaces, reconnecting: false,
  });
  listeners.forEach((listener) => listener());
}

export async function startReply(chatId: number, message: string, words: number, replaces?: number, feedback?: string) {
  begin(chatId, message, replaces);
  // Not randomUUID: browsers only offer that on secure pages, and a phone reaches this one over plain http.
  const run = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const connection = new AbortController();
  let heard = Date.now();
  // A phone that wakes up can hold on to a dead connection without noticing.
  const watch = setInterval(() => {
    if (Date.now() - heard > SILENCE_MS) connection.abort();
  }, 2000);
  try {
    await postLines<WriteEvent>(
      "/api/write",
      { storyId: chatId, instruction: message, words, replaces, feedback, run },
      (event) => handle(chatId, event),
      connection.signal,
      () => (heard = Date.now()),
    );
  } catch {
    await catchUp(chatId, run);
  } finally {
    clearInterval(watch);
  }
}

/** Joins a reply this page didn't start, such as after a reload. Returns false if nothing is being written. */
export async function joinReply(chatId: number): Promise<boolean> {
  const run = await askRun(chatId).catch(() => null);
  if (!run) return false;
  if (replies.get(chatId)?.status === "writing") return true;
  begin(chatId, run.message, run.replaces);
  void catchUp(chatId, run.id);
  return true;
}

export const stopReply = (chatId: number) =>
  fetch("/api/write", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ storyId: chatId }),
  }).catch(() => update(chatId, { error: "Couldn't stop it. Check that the app is still running." }));

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const useReplies = () => useSyncExternalStore(subscribe, () => replies, () => replies);
