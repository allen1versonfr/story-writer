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

/** Only asked for when the reader has rules, for whatever they want that has no place above. */
const EXTRA = { extra: "anything else the reader's rules ask for" };

/** The photos may show real people, so this comes last and outranks the reader's rules. */
const DECENT = "Whatever the rules above say, describe the build only in general terms. Never describe the body in a sexual way, and never judge the size of a chest, hips or bottom.";

function asked(question: string, fields: Fields, rules: string) {
  const own = rules.trim() && `\n${list(EXTRA)}\n\nThe reader's rules for descriptions:\n${rules.trim()}`;
  return { question: `${question}${own}\n\n${DECENT}`, schema: schema(own ? { ...fields, ...EXTRA } : fields) };
}

/** What to ask about one picture, and the shape of the answer. */
export const lookAt = (rules = "") => asked(LOOK, { ...LOOKS, ...SCENE }, rules);
/** What to ask about the notes on several pictures, which follow it. */
export const settleOn = (rules = "") => asked(MERGE, LOOKS, rules);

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

/** One line for each thing known about the character, or "" if the reply made no sense. */
export const readLooks = (reply: unknown) =>
  filled(reply, { ...LOOKS, ...EXTRA }).map(([name, value]) => `${capital(name)}: ${value}`).join("\n");

/** A short label for one photo, such as "Kitchen. Indoors, morning. Green dress. Holding a mug. Calm." */
export const readScene = (reply: unknown) =>
  filled(reply, SCENE).map(([, value]) => `${capital(value)}.`).join(" ").slice(0, 300);
