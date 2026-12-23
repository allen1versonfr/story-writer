import sharp from "sharp";

const SIDE = 32;

/** A tiny copy of a picture with its shape in front, for telling whether two files show the same thing. */
export async function printOf(bytes: Buffer): Promise<string> {
  const { data, info } = await sharp(bytes).rotate().flatten({ background: "#ffffff" }).toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
  const tiny = await sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } })
    .resize(SIDE, SIDE, { fit: "fill" })
    .raw()
    .toBuffer();
  return `${(info.width / info.height).toFixed(4)}:${tiny.toString("base64")}`;
}

function read(print: string) {
  const [shape, tiny] = print.split(":");
  return { shape: Number(shape), tiny: Buffer.from(tiny, "base64") };
}

/**
 * True for a resized or re-saved copy. Strict on purpose: the next shot from the same minute is a different photo, and
 * leaving that out would be worse than letting a copy in.
 */
export function samePicture(one: string, other: string): boolean {
  const [a, b] = [read(one), read(other)];
  if (Math.abs(a.shape / b.shape - 1) > 0.015 || a.tiny.length !== b.tiny.length) return false;
  let sum = 0;
  for (let i = 0; i < a.tiny.length; i++) {
    const off = Math.abs(a.tiny[i] - b.tiny[i]);
    if (off > 32) return false;
    sum += off;
  }
  return sum / a.tiny.length < 2.5;
}
