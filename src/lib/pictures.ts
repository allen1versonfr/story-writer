import { castOf } from "./cast.ts";
import { askOnce } from "./ai.ts";
import { estimateTokens } from "./cost.ts";
import { paragraphs } from "./paragraphs.ts";
import { shortlist } from "./shortlist.ts";
import * as store from "./store.ts";
import type { ModelSettings, Picture } from "./types.ts";

const MAX_PICTURES = 2;
const SHORTLIST = 14;

/** Shorter replies are usually answers to a question, not scenes. */
const SHORTEST_SCENE = 60;

/** Below this, the model is saying the photo is only the least bad one. */
const GOOD_FIT = 8;

const text = { type: "string" };
const number = { type: "integer" };
// Describing the scene first makes the scores far more reliable.
const SCHEMA = {
  type: "object",
  properties: {
    place: text,
    time_and_weather: text,
    doing: text,
    closest: {
      type: "array",
      maxItems: MAX_PICTURES,
      items: {
        type: "object",
        properties: { photo: number, score: number, paragraph: number },
        required: ["photo", "score", "paragraph"],
      },
    },
  },
  required: ["place", "time_and_weather", "doing", "closest"],
};

const TASK = `First note the scene's place, its time and weather, and what the character is doing, in at most five words each. Then list the ${MAX_PICTURES} closest photos, best first:
- score: 0 to 10. 10 looks like this very moment and 8 fits well. Give 3 or less if its place, weather or time of day clashes with the scene, if its clothes would look out of place there, or if it shows a group and the scene doesn't, even when nothing else is closer.
- paragraph: the number of the paragraph it fits best.
Reply only with compact JSON on one line, like {"place":"...","time_and_weather":"...","doing":"...","closest":[{"photo":4,"score":9,"paragraph":2}]}.`;

const CHECK_SCHEMA = {
  type: "object",
  properties: { photo_place: text, scene_place: text, same_place: { type: "boolean" }, same_time: { type: "boolean" } },
  required: ["photo_place", "scene_place", "same_place", "same_time"],
};

/** A pick from a list is sometimes just the least bad one, so each is judged again without the others. */
async function belongs(note: string, scene: string, settings: ModelSettings, signal: AbortSignal) {
  const content = `A reader sees one photo beside a scene of a story. Check whether they could show the same moment.

PHOTO: ${note}

SCENE: ${scene}

- photo_place and scene_place: the kind of place each one is in, in one to three words.
- same_place: true only if those are the same kind of place. A beach and a courtroom are not, an office and a courtroom are not, a kitchen and a home kitchen are.
- same_time: false only if one is clearly at night and the other clearly by day, or their weather clashes. Otherwise true.
Reply only with JSON.`;
  const reply = await askOnce(settings, { role: "user", content }, 80, signal, CHECK_SCHEMA);
  const { same_place, same_time } = (reply.json ?? {}) as Record<string, unknown>;
  return { ...reply, fits: same_place === true && same_time !== false };
}

/** Keeps only good fits that exist, each photo and each paragraph once. */
export function validPicks(reply: unknown, photoCount: number, paragraphCount: number) {
  const raw = (reply as { closest?: unknown } | null)?.closest;
  const seen = new Set<string>();
  return (Array.isArray(raw) ? raw : [])
    .map((pick) => ({ photo: Number(pick?.photo), paragraph: Number(pick?.paragraph), score: Number(pick?.score) }))
    .filter(({ photo, paragraph, score }) => {
      const real = Number.isInteger(photo) && photo >= 1 && photo <= photoCount;
      const placed = Number.isInteger(paragraph) && paragraph >= 1 && paragraph <= paragraphCount;
      if (!real || !placed || !(score >= GOOD_FIT)) return false;
      if (seen.has(`photo ${photo}`) || seen.has(`paragraph ${paragraph}`)) return false;
      seen.add(`photo ${photo}`).add(`paragraph ${paragraph}`);
      return true;
    })
    .map(({ photo, paragraph }) => ({ photo, paragraph }))
    .slice(0, MAX_PICTURES);
}

/** Asks the writing model which photos of this story's characters fit a part, and saves them. */
export async function matchPictures(partId: number, settings: ModelSettings, signal: AbortSignal): Promise<Picture[]> {
  const part = store.getPart(partId);
  const story = part && store.getStory(part.storyId);
  if (!part || !story) throw new Error("This part no longer exists.");
  if (part.text.split(/\s+/).length < SHORTEST_SCENE) return [];
  // The same photo again soon would feel like a mistake, but in a long chat it may come back.
  const recent = new Set(story.parts.slice(-6).flatMap((p) => p.pictures.map((picture) => picture.photoId)));
  const cast = castOf(store.listCharacters(), story.characterIds);
  // A scene that names nobody may still be about them, as "she" or "he".
  const lower = part.text.toLowerCase();
  const named = cast.filter((c) => lower.includes(c.name.toLowerCase().split(/[\s.]/)[0]));
  const labeled = (named.length ? named : cast).flatMap((c) =>
    store
      .listPhotos(c.id)
      .filter((photo) => photo.note && !recent.has(photo.id))
      .map(({ id, note }) => ({ id, note, name: c.name })),
  );
  const candidates = shortlist(part.text, labeled, SHORTLIST);
  if (candidates.length === 0) return [];

  const scene = paragraphs(part.text);
  const content = [
    "You are checking which photos could illustrate a scene.",
    `# SCENE\n${scene.map((line, i) => `[${i + 1}] ${line}`).join("\n")}`,
    `# PHOTOS\n${candidates.map(({ note, name }, i) => `${i + 1}. ${name}: ${note}`).join("\n")}`,
    TASK,
  ].join("\n\n");
  if (estimateTokens(content) + 300 > settings.context) return [];

  const reply = await askOnce(settings, { role: "user", content }, 200, signal, SCHEMA);
  const picks = validPicks(reply.json, candidates.length, scene.length);
  const pictures: Picture[] = [];
  for (const { photo, paragraph } of picks) {
    const { id, note } = candidates[photo - 1];
    const check = await belongs(note, part.text.slice(0, 6000), settings, signal);
    store.addCost(partId, check);
    // The photo can have been deleted while the model was thinking.
    if (check.fits && store.getPhoto(id)) pictures.push({ photoId: id, paragraph: paragraph - 1 });
  }
  store.addPictures(partId, pictures);
  store.addCost(partId, reply);
  return pictures;
}
