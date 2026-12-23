"use server";

import { castOf } from "@/lib/cast";
import { chatTitle } from "@/lib/chat-title";
import { isWriting, stopWriting } from "@/lib/generate";
import { startNotes, stopNotes } from "@/lib/memory";
import { revalidatePath } from "next/cache";
import { nextModel } from "@/lib/settings";
import { removeCharacter, removePhotos } from "@/lib/photos";
import * as store from "@/lib/store";
import { MAX_LEARNED } from "@/lib/taste";
import type { Role, Service } from "@/lib/types";

export type Result = { ok: true; id: number } | { ok: false; error: string };

const text = (form: FormData, name: string) =>
  String(form.get(name) ?? "").replace(/\r\n/g, "\n").trim();

const optionalId = (form: FormData, name: string) => Number(form.get(name)) || null;

function change(work: () => number | void): Result {
  try {
    const id = work() ?? 0;
    revalidatePath("/", "layout");
    return { ok: true, id };
  } catch (error) {
    console.error(error);
    return { ok: false, error: error instanceof Error ? error.message : "Saving failed." };
  }
}

function required(value: string, message: string) {
  if (!value) throw new Error(message);
  return value;
}

export async function saveCharacter(form: FormData) {
  return change(() => {
    const [ids, names, notes] = ["alternateId", "alternateName", "alternateNotes"].map((name) => form.getAll(name).map((value) => String(value).replace(/\r\n/g, "\n").trim()));
    const alternates = names.map((name, i) => ({
      id: Number(ids[i]) || null,
      name: required(name, "Give each alternate personality a name."),
      notes: required(notes[i], `Write some notes for "${name}".`),
    }));
    const id = store.saveCharacter(optionalId(form, "id"), {
      name: required(text(form, "name"), "Give the character a name."),
      description: text(form, "description"),
      personality: text(form, "personality"),
      appearance: text(form, "appearance"),
      everywhere: form.has("everywhere") ? 1 : 0,
    });
    store.saveAlternates(id, alternates);
    return id;
  });
}

export async function saveFact(form: FormData) {
  return change(() =>
    store.saveFact(optionalId(form, "id"), {
      name: required(text(form, "name"), "Give the world fact a name."),
      keys: text(form, "keys"),
      body: required(text(form, "body"), "Write what the AI should know."),
    }),
  );
}

export async function deleteFact(id: number) {
  return change(() => store.deleteFact(id));
}

/** The selects from Personalities, by character id. */
const personalitiesIn = (form: FormData) =>
  Object.fromEntries(
    [...form.entries()].filter(([name, value]) => name.startsWith("personality-") && value).map(([name, value]) => [name.slice(12), Number(value)]),
  );

export async function savePrompt(form: FormData) {
  return change(() =>
    store.savePrompt(optionalId(form, "id"), {
      title: required(text(form, "title"), "Give the master prompt a name."),
      body: required(text(form, "body"), "Paste or upload the master prompt text."),
    }),
  );
}

export async function saveStoryPrompt(form: FormData) {
  return change(() => {
    const body = required(text(form, "body"), "Write the story prompt first.");
    return store.saveStoryPrompt(optionalId(form, "id"), {
      title: text(form, "title") || chatTitle(body, []),
      body,
      characterIds: form.getAll("characterIds").map(Number),
    });
  });
}

/** Puts a message from a chat in the vault, with that chat's characters. */
export async function keepMessage(partId: number) {
  return change(() => {
    const part = store.getPart(partId);
    const story = part && store.getStory(part.storyId);
    if (!story) throw new Error("This message no longer exists.");
    const body = part.instruction;
    return store.saveStoryPrompt(null, { title: chatTitle(body, []), body, characterIds: story.characterIds });
  });
}

export async function deleteStoryPrompt(id: number) {
  return change(() => store.deleteStoryPrompt(id));
}

export async function saveStory(form: FormData) {
  return change(() =>
    store.saveStory(optionalId(form, "id"), {
      title: required(text(form, "title"), "Give the chat a title."),
      promptId: optionalId(form, "promptId"),
      styleId: optionalId(form, "styleId"),
      characterIds: form.getAll("characterIds").map(Number),
      personalities: personalitiesIn(form),
      showPictures: form.has("showPictures") ? 1 : 0,
      creativity: Number(text(form, "creativity")) || undefined,
    }),
  );
}

/** Starts a new chat that shares this one's story up to and including this part. */
export async function branchChat(partId: number) {
  return change(() => store.branchStory(partId));
}

/** Starts a chat named after its first message. */
export async function createChat(message: string, characterIds: number[], promptId: number | null, personalities: Record<number, number>, styleId: number | null) {
  return change(() => {
    const names = castOf(store.listCharacters(), characterIds).map((c) => c.name);
    return store.saveStory(null, { title: chatTitle(message, names), promptId, styleId, characterIds, personalities, showPictures: 1 });
  });
}

export async function deleteCharacter(id: number) {
  return change(() => removeCharacter(id));
}

/** Makes a photo or video stand for its character. */
export async function setPortrait(photoId: number) {
  return change(() => store.setPortrait(photoId));
}

export async function saveStyle(form: FormData) {
  return change(() => {
    const id = optionalId(form, "id");
    const style = store.getStyle(id);
    if (!style) throw new Error("This style no longer exists.");
    return store.saveStyle(id, {
      ...style,
      name: required(text(form, "name"), "Give the style a name."),
      guide: required(text(form, "guide"), "The guide can't be empty. Delete the style instead."),
      examples: style.passages.length === 0 || form.has("examples") ? 1 : 0,
    });
  });
}

export async function deleteStyle(id: number) {
  return change(() => store.deleteStyle(id));
}

export async function deletePhotos(ids: number[]) {
  return change(() => removePhotos(ids));
}

export async function deletePrompt(id: number) {
  return change(() => store.deletePrompt(id));
}

export async function deleteStory(id: number) {
  await stopNotes(id);
  return change(() => {
    stopWriting(id);
    store.deleteStory(id);
  });
}

export async function saveTaste(form: FormData) {
  return change(() => {
    const learned = text(form, "learned").split("\n").map((line) => line.replace(/^[-*\s]+/, "").trim()).filter(Boolean);
    store.saveTaste({ rules: text(form, "rules").slice(0, 8000), looks: text(form, "looks").slice(0, 1500), learned: learned.slice(-MAX_LEARNED), learning: form.has("learning") });
  });
}

export async function saveModel(form: FormData) {
  return change(() => {
    const role: Role = text(form, "role") === "vision" ? "vision" : "writing";
    const settings = store.getSettings();
    const next = nextModel(settings[role], {
      service: text(form, "service") as Service,
      baseUrl: text(form, "baseUrl"),
      apiKey: text(form, "apiKey"),
      model: text(form, "model"),
      fallback: text(form, "fallback"),
      context: Number(text(form, "context")),
      reasoning: text(form, "reasoning"),
      priceIn: Number(text(form, "priceIn")),
      priceOut: Number(text(form, "priceOut")),
    });
    store.saveSettings({ ...settings, [role]: next });
  });
}

/** Swaps the appearance with the one it replaced, so undoing can itself be undone. */
export async function undoAppearance(id: number, current: string) {
  return change(() => {
    const before = store.appearanceBefore(id);
    if (before === null) throw new Error("There is nothing to undo.");
    store.replaceAppearance(id, current, before);
  });
}

/** Changes a part. Notes that covered it are written again right away, so the next reply has them. */
async function changePart(id: number, work: () => void) {
  const chat = store.getPart(id)?.storyId;
  if (chat) await stopNotes(chat);
  const result = change(work);
  if (chat && !isWriting()) startNotes(chat);
  return result;
}

export async function updatePart(id: number, body: string) {
  return changePart(id, () => store.updatePart(id, required(body.trim(), "A part can't be empty. Delete it instead.")));
}

export async function saveNotes(chatId: number, notes: string) {
  await stopNotes(chatId);
  return change(() => store.editNotes(chatId, notes.replace(/\r\n/g, "\n").trim().slice(0, 6000)));
}

/** Throws the notes away and starts over from the chat itself. */
export async function rewriteNotes(chatId: number) {
  await stopNotes(chatId);
  return change(() => {
    if (isWriting()) throw new Error("A reply is being written. Try again when it's done.");
    store.editNotes(chatId, "");
    startNotes(chatId);
  });
}

export async function removePicture(partId: number, photoId: number) {
  return change(() => store.removePicture(partId, photoId));
}

export async function swapPicture(partId: number, oldPhoto: number, newPhoto: number) {
  return change(() => store.swapPicture(partId, oldPhoto, newPhoto));
}

export async function deletePart(id: number) {
  return changePart(id, () => store.deletePart(id));
}
