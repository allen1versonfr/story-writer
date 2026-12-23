import { paragraphs } from "./paragraphs.ts";

/** Browsers cut off speech that goes on too long in one go, so a reply is read a few sentences at a time. */
const LONGEST = 220;

export function spoken(text: string): string[] {
  const pieces: string[] = [];
  for (const line of paragraphs(text)) {
    // Asterisks and underscores mark emphasis, and some voices say them out loud.
    const plain = line.replace(/[*_#]+/g, "").trim();
    let piece = "";
    for (const sentence of plain.match(/[^.!?\u2026]+[.!?\u2026]*["'\u201d\u2019)]*\s*|[.!?\u2026]+\s*/g) ?? []) {
      if (piece && piece.length + sentence.length > LONGEST) {
        pieces.push(piece.trim());
        piece = "";
      }
      piece += sentence;
      while (piece.length > LONGEST) {
        const space = piece.lastIndexOf(" ", LONGEST);
        const cut = space > 0 ? space : LONGEST;
        pieces.push(piece.slice(0, cut).trim());
        piece = piece.slice(cut).trimStart();
      }
    }
    if (piece.trim()) pieces.push(piece.trim());
  }
  return pieces.filter((piece) => /[\p{L}\p{N}]/u.test(piece));
}
