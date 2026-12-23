import { askOnce } from "./ai.ts";
import * as store from "./store.ts";
import { withLesson } from "./taste.ts";
import type { ModelSettings } from "./types.ts";

const PREFERENCE = "writing preference";
const SCHEMA = {
  type: "object",
  properties: { kind: { type: "string", enum: ["story event", "question", PREFERENCE] }, instruction: { type: "string" } },
  required: ["kind", "instruction"],
};

const SORT = `A reader sends messages to an AI that writes their story. Sort one message.
- "story event": says what happens, or how a character acts or feels, or just asks to continue.
- "question": asks about the story.
- "writing preference": says how the text itself should be written from now on: pace, length, amount of dialogue or description, tone, point of view, habits to stop. A message that contains both an event and a preference counts as this.
instruction: for a writing preference, only that preference as one short order to the writer, under 15 words. Otherwise an empty text.
Reply only with JSON.

Examples:
"He opens the letter" -> {"kind":"story event","instruction":""}
"make him sadder here" -> {"kind":"story event","instruction":""}
"keep going" -> {"kind":"story event","instruction":""}
"what color is the car?" -> {"kind":"question","instruction":""}
"way too many metaphors" -> {"kind":"writing preference","instruction":"Avoid metaphors."}
"I love the jokes, and then they kiss" -> {"kind":"writing preference","instruction":"Include humor."}

Message: `;

const COMPARE = `A reader edited a passage an AI wrote for their story. What does the change show about how they like stories written?
- If they mostly changed facts or events, kind is "story event" and instruction is empty.
- If they changed the writing itself, such as cutting description, kind is "writing preference" and instruction is one short order to the writer, under 15 words.
Reply only with JSON.`;

/** Most messages are plot. Only those with a word like these are worth a question to the model. */
const HINT =
  /\b(too|less|more|fewer|stop|don'?t|no more|always|never|short\w*|long\w*|slow\w*|fast\w*|quick\w*|instead|like|love|hate|prefer|want|keep|from now on|boring|pace|pacing|point|describ\w*|descripti\w*|dialogu?e?|talk\w*|style|tone|writ\w+|person|tense|detail\w*|paragraphs?|sentences?|drag\w*|repeat\w*|repetitive)\b/i;
const LONGEST_MESSAGE = 600;

/** The sentences that could hold a wish. A wish next to plot is easily missed, so each is judged without the rest. */
export function hopefuls(message: string): string {
  if (message.length > LONGEST_MESSAGE) return "";
  const sentences = message.split(/(?<=[.!?])\s+|\n+/);
  return sentences.filter((sentence) => HINT.test(sentence)).join(" ");
}

/** The paragraphs an edit changed, on both sides, or null if it changed too little to say anything. */
export function changedText(before: string, after: string): { before: string; after: string } | null {
  const split = (text: string) => text.split(/\n+/).map((line) => line.trim()).filter(Boolean);
  const [old, now] = [split(before), split(after)];
  const cut = (lines: string[], other: string[]) => lines.filter((line) => !other.includes(line)).join("\n").slice(0, 1500);
  const change = { before: cut(old, now), after: cut(now, old) };
  return Math.max(change.before.length, change.after.length) < 40 ? null : change;
}

type Lesson = { learned: string; cost: number; costExact: number };

async function ask(settings: ModelSettings, content: string, signal: AbortSignal): Promise<Lesson> {
  const reply = await askOnce(settings, { role: "user", content }, 80, signal, SCHEMA);
  const { kind, instruction } = (reply.json ?? {}) as { kind?: unknown; instruction?: unknown };
  const learned = kind === PREFERENCE && typeof instruction === "string" ? instruction.trim().replace(/\s+/g, " ") : "";
  return { ...reply, learned: learned.length <= 160 ? learned : "" };
}

/**
 * Looks for lasting wishes in what the reader just wrote and in their edit of the reply before it, and remembers them.
 * Feedback given with "Try again" is always worth a look. Returns what was learned.
 */
export async function learnFrom(
  partId: number,
  message: string,
  feedback: string,
  settings: ModelSettings,
  signal: AbortSignal,
): Promise<string[]> {
  if (!store.getTaste().learning) return [];
  const questions: string[] = [];
  if (feedback) questions.push(SORT + JSON.stringify(feedback.slice(0, LONGEST_MESSAGE)));
  else if (hopefuls(message)) questions.push(SORT + JSON.stringify(hopefuls(message)));
  const edit = store.takeEdit(partId);
  const change = edit && changedText(edit.before, edit.after);
  if (change) questions.push(`${COMPARE}\n\nBEFORE:\n${change.before || "(nothing)"}\n\nAFTER:\n${change.after || "(removed)"}`);

  const learned: string[] = [];
  for (const question of questions) {
    const lesson = await ask(settings, question, signal);
    store.addCost(partId, lesson);
    if (!lesson.learned) continue;
    // Read again: the reader may have changed the list meanwhile.
    const taste = store.getTaste();
    store.saveTaste({ ...taste, learned: withLesson(taste.learned, lesson.learned) });
    learned.push(lesson.learned);
  }
  return learned;
}
