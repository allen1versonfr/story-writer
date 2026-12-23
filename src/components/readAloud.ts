"use client";

import { useSyncExternalStore } from "react";
import { spoken } from "@/lib/speech";

/** Kept in this browser, because each device has voices of its own. An empty voice means the device's usual one. */
export type Reading = { voice: string; rate: number; auto: boolean };

const KEY = "read-aloud";
const USUAL: Reading = { voice: "", rate: 1, auto: false };

type State = { partId: number | null; error: string; reading: Reading; voices: SpeechSynthesisVoice[]; ready: boolean };
const NOTHING: State = { partId: null, error: "", reading: USUAL, voices: [], ready: false };

let state = NOTHING;
let started = false;
/** Goes up with every start and stop, so late events from cancelled speech are ignored. */
let turn = 0;
/** Browsers can drop speech that nothing refers to before it has finished. */
let queue: SpeechSynthesisUtterance[] = [];
const listeners = new Set<() => void>();

function update(change: Partial<State>) {
  state = { ...state, ...change };
  listeners.forEach((listener) => listener());
}

/** Some browsers also offer voices that send the text to a company to be read. Stories stay on the device. */
const localVoices = () => speechSynthesis.getVoices().filter((voice) => voice.localService);

function start() {
  started = true;
  let reading = USUAL;
  try {
    reading = { ...USUAL, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    // Unreadable or blocked storage: use the usual settings.
  }
  if (!("speechSynthesis" in window)) return update({ reading, ready: true });
  update({ reading, voices: localVoices(), ready: true });
  // Voices often arrive a moment after the page.
  speechSynthesis.addEventListener?.("voiceschanged", () => update({ voices: localVoices() }));
}

export function setReading(change: Partial<Reading>) {
  const reading = { ...state.reading, ...change };
  update({ reading });
  try {
    localStorage.setItem(KEY, JSON.stringify(reading));
  } catch {
    // Blocked storage: it still counts until the page is closed.
  }
}

export function stopReading() {
  turn++;
  queue = [];
  if ("speechSynthesis" in window) speechSynthesis.cancel();
  if (state.partId !== null) update({ partId: null });
}

function speech(text: string) {
  const voice =
    state.voices.find((v) => v.voiceURI === state.reading.voice) ??
    state.voices.find((v) => v.default) ??
    state.voices.find((v) => v.lang.startsWith(navigator.language.slice(0, 2))) ??
    state.voices[0];
  const piece = new SpeechSynthesisUtterance(text);
  piece.voice = voice;
  piece.lang = voice.lang;
  piece.rate = state.reading.rate;
  return piece;
}

/** Reads a text aloud. partId says which reply it belongs to, and is 0 for a sample. */
export function readAloud(partId: number, text: string) {
  stopReading();
  if (state.voices.length === 0) return update({ error: "This device has no voice of its own to read with." });
  const mine = ++turn;
  queue = spoken(text).map(speech);
  if (queue.length === 0) return;
  for (const piece of queue) {
    piece.onerror = (event) => {
      if (mine !== turn) return;
      stopReading();
      update({ error: event.error === "not-allowed" ? "The browser only reads after you press something on the page." : "Reading aloud stopped. Try again." });
    };
  }
  queue.at(-1)!.onend = () => mine === turn && stopReading();
  update({ partId, error: "" });
  queue.forEach((piece) => speechSynthesis.speak(piece));
}

/** iPhones only allow speech that began with a tap, so sending a message opens the way for its reply. */
export function allowReading() {
  if (state.reading.auto && state.voices.length > 0 && state.partId === null) speechSynthesis.speak(new SpeechSynthesisUtterance(""));
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!started) start();
  return () => void listeners.delete(listener);
}

export const useReadAloud = () => useSyncExternalStore(subscribe, () => state, () => NOTHING);
