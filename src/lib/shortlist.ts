export type Candidate = { id: number; name: string; note: string };

/** Words that point at the same kind of picture. */
const KINDS = [
  "rain storm thunder thunderstorm lightning wet umbrella downpour",
  "night dark evening moon midnight stars dusk lamp lantern",
  "day sun sunny sunlight bright morning noon afternoon",
  "snow ice winter frost cold mountain peak",
  "beach sea ocean shore pier harbor boat wave water dock pool lake swim",
  "forest wood tree garden park grass field flower leaf",
  "street city road car traffic sidewalk shop store crowd",
  "kitchen cook mug cup coffee tea eat dinner breakfast table",
  "bed bedroom sleep pillow blanket wake",
  "office desk computer work meeting court courtroom school class",
  "bar club party dance drink music restaurant",
  "gym run train fight exercise sweat",
  "smile laugh happy cheerful grin joy playful",
  "sad cry tear lonely alone grief",
  "angry shout glare furious tense serious",
  "sofa couch living home house room door window indoor",
  "outdoor outside sky wind cloud",
].map((group) => group.split(" "));

const COMMON = new Set("the and with her his their she for from that this into over under near front wearing standing sitting looking plain".split(" "));

function stem(word: string) {
  const root = word.replace(/(ing|ed|es|s|y)$/, "");
  return root.length >= 3 ? root : word;
}
const KIND_OF = new Map(KINDS.flatMap((group, i) => group.map((word) => [stem(word), `kind ${i}`] as const)));

/** The things a text is about: its longer words, plus the kinds of picture they point at. */
function topics(text: string): Set<string> {
  const found = new Set<string>();
  for (const word of text.toLowerCase().match(/\p{L}{3,}/gu) ?? []) {
    if (COMMON.has(word)) continue;
    const root = stem(word);
    found.add(root);
    const kind = KIND_OF.get(root);
    if (kind) found.add(kind);
  }
  return found;
}

/** The photos whose labels have most in common with a scene, so the writing model only has to judge a few. */
export function shortlist<T extends Candidate>(scene: string, candidates: T[], size: number): T[] {
  const about = new Map(candidates.map((photo) => [photo.id, topics(photo.note)]));
  const uses = new Map<string, number>();
  for (const found of about.values()) for (const topic of found) uses.set(topic, (uses.get(topic) ?? 0) + 1);
  const wanted = topics(scene);
  // What sets one photo apart says more than what they all share.
  const score = (photo: T) =>
    [...about.get(photo.id)!].reduce((sum, topic) => sum + (wanted.has(topic) ? 1 / uses.get(topic)! : 0), 0);
  return candidates
    .map((photo) => ({ photo, score: score(photo) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, size)
    .map(({ photo }) => photo);
}
