import { shortlist } from "./shortlist.ts";
import type { Style } from "./types.ts";

export const MAX_PASSAGES = 40;
export const FEWEST_WORDS = 200;
const LONGEST = 170;
const SHORTEST = 60;
const SHOWN = 2;
/** How much of a story the model reads at a time, and how many times. */
const CHUNK_WORDS = 1800;
const MAX_CHUNKS = 6;

export const countWords = (text: string) => text.split(/\s+/).filter(Boolean).length;

const spread = <T>(items: T[], most: number): T[] =>
  items.length <= most ? items : Array.from({ length: most }, (_, i) => items[Math.floor((i * items.length) / most)]);

/** Paragraphs without headings and dividers. Text pasted from a chat often has single line breaks between them. */
function paragraphsOf(text: string): string[] {
  const clean = text.replace(/\r\n?/g, "\n");
  const lines = clean.split(/\n\s*\n/.test(clean.trim()) ? /\n\s*\n/ : /\n/);
  return lines.map((line) => line.replace(/\s+/g, " ").trim()).filter((line) => /\p{L}/u.test(line) && !/^#{1,6}\s/.test(line));
}

/** Splits a paragraph that is too long on its own, between sentences. */
function shorten(paragraph: string): string[] {
  if (countWords(paragraph) <= LONGEST) return [paragraph];
  const pieces: string[] = [];
  let piece = "";
  for (const sentence of paragraph.split(/(?<=[.!?]["'\u201d\u2019]?)\s+/)) {
    if (piece && countWords(`${piece} ${sentence}`) > LONGEST) {
      pieces.push(piece);
      piece = "";
    }
    piece = piece ? `${piece} ${sentence}` : sentence;
  }
  return [...pieces, piece].filter((text) => countWords(text) <= LONGEST);
}

/** Short stretches of a story to show the writer as examples, from all over it. */
export function passagesFrom(text: string): string[] {
  const passages: string[] = [];
  let passage = "";
  for (const paragraph of paragraphsOf(text).flatMap(shorten)) {
    if (passage && countWords(`${passage} ${paragraph}`) > LONGEST) {
      passages.push(passage);
      passage = "";
    }
    passage = passage ? `${passage}\n\n${paragraph}` : paragraph;
  }
  return mergePassages([], [...passages, passage].filter((text) => countWords(text) >= SHORTEST));
}

export const mergePassages = (old: string[], added: string[]) => spread([...new Set([...old, ...added])], MAX_PASSAGES);

/** What the model reads to describe the style. Long stories are sampled from start to end. */
export function chunksOf(text: string): string[] {
  const chunks: string[] = [];
  let chunk = "";
  for (const paragraph of paragraphsOf(text)) {
    chunk = chunk ? `${chunk}\n\n${paragraph}` : paragraph;
    if (countWords(chunk) >= CHUNK_WORDS) {
      chunks.push(chunk);
      chunk = "";
    }
  }
  // A short leftover says little, unless it is all there is.
  if (chunk && (chunks.length === 0 || countWords(chunk) >= CHUNK_WORDS / 3)) chunks.push(chunk);
  return spread(chunks, MAX_CHUNKS).map((text) => text.slice(0, CHUNK_WORDS * 9));
}

/** What can be counted instead of left to a small model, which often gets it wrong. English only: other languages just get less. */
export function measure(text: string): string {
  const narration = text.replace(/"[^"\n]*"|\u201c[^\u201d\n]*\u201d/g, " ");
  const [all, told] = [countWords(text), countWords(narration)];
  const share = (words: RegExp) => (narration.match(words) ?? []).length / Math.max(told, 1);
  const person =
    share(/\byour?\b/gi) > 0.02
      ? 'It is told in second person: the main character is "you".'
      : share(/\b(I|my|me)\b/g) > 0.015
        ? 'It is told in first person: the narrator is "I".'
        : share(/\b(he|she|they|his|her|their)\b/gi) > 0.01 && "It is told in third person.";
  const sentences = text.split(/[.!?\u2026]+["'\u201d\u2019]?(?:\s|$)/).filter((sentence) => /\p{L}/u.test(sentence)).length;
  const talk = Math.round((100 * (all - told)) / Math.max(all, 1));
  return [person, `Sentences have ${Math.max(1, Math.round(all / Math.max(sentences, 1)))} words on average.`, `About ${talk}% of the text is dialogue.`].filter(Boolean).join(" ");
}

/** The guide as the writer sees it, or "" without one. */
export const styleText = (style?: Pick<Style, "guide"> | null) =>
  style?.guide.trim()
    ? `# WRITING STYLE\n\nThis is how the story should be written. It says nothing about what happens in it.\n\n${style.guide.trim()}`
    : "";

/** The examples closest to a scene. */
export function examplesFor(style: Pick<Style, "passages" | "examples"> | null | undefined, scene: string): string {
  if (!style?.examples || style.passages.length === 0) return "";
  const picked = shortlist(scene, style.passages.map((note, id) => ({ id, name: "", note })), SHOWN);
  return `EXAMPLES OF THE STYLE, FROM OTHER STORIES:\n${picked.map(({ note }) => `<<<\n${note}\n>>>`).join("\n")}\nMatch how these are written: their rhythm, detail and dialogue. Their people, places and events are not part of this story, so never mention them, and never copy a sentence.\n\n`;
}
