import { decent, type Request, requestsIn } from "./requests.ts";

const LOOKS = {
  age: "apparent age, such as early thirties",
  build: "how tall they seem and their overall build, such as slim, sturdy or athletic",
  posture: "how they stand, move and hold themselves",
  face: "shape of the face, cheekbones, jaw, nose and lips",
  expression: "how they usually look at people, and their smile",
  hair: "exact color and shades, length, texture, parting and how it is worn",
  eyes: "color, shape, brows and lashes",
  skin: "tone, undertone and texture",
  grooming: "makeup, facial hair, nails",
  marks: "scars, freckles, moles, tattoos, piercings, glasses or other lasting features, and where they are",
  style: "what they like to wear: kinds of clothes, colors, fabrics, jewelry, how dressed up. Their taste, not one outfit",
};
const SCENE = {
  people: "alone, or who else is in the picture",
  place: "the exact kind of place, such as kitchen, office, beach or mountain pass",
  light: "indoors or outdoors, time of day and weather",
  wearing: "main clothing with its color",
  doing: "pose or action, and anything held",
  mood: "one or two words",
};

type Fields = Record<string, string>;

const schema = (fields: Fields) => ({
  type: "object",
  properties: Object.fromEntries(Object.keys(fields).map((name) => [name, { type: "string" }])),
  required: Object.keys(fields),
});
const list = (fields: Fields) => Object.entries(fields).map(([name, what]) => `- ${name}: ${what}`).join("\n");

const RULES = `Use phrases, not sentences, and be exact about shades, lengths, shapes and textures. Describe only what the pictures show. Use an empty text for anything you can't tell. Describe a real person even if the picture is drawn, and never say who they might really be. Reply only with JSON holding exactly these texts:`;

const LOOK = `This picture shows a fictional character, as visual reference for a story. ${RULES}\n${list({ ...LOOKS, ...SCENE })}`;

export const SCENE_ONLY = `This picture shows a fictional character. Label it, so it can be matched to scenes of a story. ${RULES}\n${list(SCENE)}`;
export const SCENE_SCHEMA = schema(SCENE);

/** The same question about a video, shown as several pictures. */
export const inVideo = (question: string) =>
  question.replace("This picture shows", "These pictures are moments of one short video, in order. It shows").replace(" Label it,", " Label the video as a whole, saying what happens in it under doing,");

const MERGE = `Below, after NOTES, are notes on one fictional character, each taken from a different picture. Settle on a single version for a novelist. For lasting features, keep what most notes say. For style, describe the taste the pictures share, and never list outfits. ${RULES}\n${list(LOOKS)}`;

/** The photos may show real people, so this comes last and outranks what the reader asks for. */
const DECENT = "Whatever is asked above, never describe the body in a sexual way, and never judge the size of a chest, hips or bottom.";

const fieldsFor = (wanted: Request[]): Fields =>
  Object.fromEntries(
    wanted.map(({ key, name, text, size }) => [
      key,
      `${name || `${text}. Start with a name for this of one to three words and a colon`}${size ? ". Must be a number with its unit, never only a word such as long or medium" : ""}`,
    ]),
  );

/** Exact answers can't be seen in a photo, and a model told to leave out what it can't tell would skip every one. */
const GUESS = `The reader wants the ones starting with "asked" in every description. For these only, never leave the text empty and never say it can't be told: give your best guess. For a length, height, width or other size, judge it against the head, the hands and things nearby, and give a number with its unit: the unit asked for, or else inches with centimeters in brackets. Keep to what is possible for a person: most adults' fingers are 2.5 to 3.5 inches long, and their heads about 9 inches tall. Give only the answer, not how you worked it out.`;

const SETTLE = " Where the notes give different numbers, choose one in the middle.";

function asked(question: string, fields: Fields, rules: string, extra = "") {
  const own = fieldsFor(requestsIn(rules).wanted);
  const some = Object.keys(own).length > 0;
  return { question: `${question}${some ? `\n${list(own)}\n\n${GUESS}${extra}` : ""}\n\n${DECENT}`, schema: schema({ ...fields, ...own }) };
}

/** What to ask about one picture, and the shape of the answer. */
export const lookAt = (rules = "") => asked(LOOK, { ...LOOKS, ...SCENE }, rules);
/** What to ask about the notes on several pictures, which follow it. */
export const settleOn = (rules = "") => asked(MERGE, LOOKS, rules, SETTLE);

/** Models say these about what they can't see, instead of leaving it out. */
const UNSEEN = /\b(indeterminate|undetermined|indiscernible|(not|cannot|can't|can’t|unable to|impossible to|hard to|difficult to) (be |easily |clearly |fully )*(discern(ible|ed)?|determined?|visible|seen?|tell|told|depicted|shown|specified|clear|described|mentioned|stated|judged?|assess(ed)?|identif(y|ied))|no .*(visible|depicted|discernible|shown))\b/i;
const EMPTY = /^(none|no|n\/?a|null|unknown|unclear|empty|not (visible|specified|clear|applicable|sure))\b/i;

function filled(reply: unknown, fields: Fields): [string, string][] {
  const given = (reply ?? {}) as Record<string, unknown>;
  return Object.keys(fields).flatMap((name): [string, string][] => {
    const value = typeof given[name] === "string" ? given[name].trim().replace(/\.$/, "").split(/[;,]\s+/).filter((bit) => !UNSEEN.test(bit)).join(", ") : "";
    return value && !EMPTY.test(value) ? [[name, value]] : [];
  });
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The answer to one request as a line of its own. The model names long ones itself, as in "Name: answer". */
function answer({ name, text: wish }: Request, value: string): string {
  const bits = value.split(/,\s+/).filter(decent).join(", ");
  const [, given, rest] = /^([^:\d]{2,40}):\s*(.+)$/.exec(bits) ?? [];
  // A name the app knows is left out if the model repeats it.
  const text = rest && (!name || given.toLowerCase() === name.toLowerCase()) ? rest : bits;
  const label = name || (given ? capital(given.replaceAll("_", " ")) : wish.length <= 50 ? capital(wish.replace(/[.:?]+$/, "")) : "Also");
  return text && `${label}: ${text}`;
}

/** One line for each thing known about the character, or "" if the reply made no sense. */
export const readLooks = (reply: unknown, rules = "") => {
  const { wanted } = requestsIn(rules);
  const answers = new Map(filled(reply, fieldsFor(wanted)));
  return [
    ...filled(reply, LOOKS).map(([name, value]) => `${capital(name)}: ${value}`),
    ...wanted.map((request) => answer(request, answers.get(request.key) ?? "")),
  ]
    .filter(Boolean)
    .join("\n");
};

/** Requests that got no usable answer, in the reader's words. */
export const unanswered = (reply: unknown, rules = "") => {
  const { wanted } = requestsIn(rules);
  const answers = new Map(filled(reply, fieldsFor(wanted)));
  return wanted.filter((request) => !answer(request, answers.get(request.key) ?? "")).map(({ text }) => text);
};

/** A short label for one photo, such as "Kitchen. Indoors, morning. Green dress. Holding a mug. Calm." */
export const readScene = (reply: unknown) =>
  filled(reply, SCENE).map(([, value]) => `${capital(value)}.`).join(" ").slice(0, 300);
