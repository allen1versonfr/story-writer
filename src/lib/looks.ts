const LOOKS = {
  age: "apparent age, such as early thirties",
  build: "height and body type",
  face: "shape of the face, nose, mouth and usual expression",
  hair: "color, length, texture and style",
  eyes: "color and shape",
  skin: "tone and texture",
  marks: "scars, freckles, tattoos, glasses or other lasting features",
  style: "what they like to wear: kinds of clothes, colors, how dressed up. Their taste, not one outfit",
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

const RULES = `Use short phrases, not sentences. Use an empty text for anything you can't tell. Describe a real person even if the picture is drawn, and never say who they might really be. Reply only with JSON holding exactly these texts:`;

export const LOOK = `This picture shows a fictional character, as visual reference for a story. ${RULES}\n${list({ ...LOOKS, ...SCENE })}`;
export const LOOK_SCHEMA = schema({ ...LOOKS, ...SCENE });

export const SCENE_ONLY = `This picture shows a fictional character. Label it, so it can be matched to scenes of a story. ${RULES}\n${list(SCENE)}`;
export const SCENE_SCHEMA = schema(SCENE);

/** The same question about a video, shown as several pictures. */
export const inVideo = (question: string) =>
  question.replace("This picture shows", "These pictures are moments of one short video, in order. It shows").replace(" Label it,", " Label the video as a whole, saying what happens in it under doing,");

export const MERGE = `Below are notes on one fictional character, each taken from a different picture. Settle on a single version for a novelist. For lasting features, keep what most notes say. For style, describe the taste the pictures share, and never list outfits. ${RULES}\n${list(LOOKS)}`;
export const MERGE_SCHEMA = schema(LOOKS);

const EMPTY = /^(none|no|n\/?a|null|unknown|unclear|empty|not (visible|specified|clear|applicable|sure))\b/i;

function filled(reply: unknown, fields: Fields): [string, string][] {
  const given = (reply ?? {}) as Record<string, unknown>;
  return Object.keys(fields).flatMap((name): [string, string][] => {
    const value = typeof given[name] === "string" ? given[name].trim().replace(/\.$/, "") : "";
    return value && !EMPTY.test(value) ? [[name, value]] : [];
  });
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** One line for each thing known about the character, or "" if the reply made no sense. */
export const readLooks = (reply: unknown) =>
  filled(reply, LOOKS).map(([name, value]) => `${capital(name)}: ${value}`).join("\n");

/** A short label for one photo, such as "Kitchen. Indoors, morning. Green dress. Holding a mug. Calm." */
export const readScene = (reply: unknown) =>
  filled(reply, SCENE).map(([, value]) => `${capital(value)}.`).join(" ").slice(0, 300);
