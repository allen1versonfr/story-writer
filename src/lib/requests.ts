/** Something the reader wants in every description. key names it for the model, and name labels its line. size is true for what is measured in numbers. */
export type Request = { key: string; name: string; text: string; size: boolean };

const MOST = 20;

const SIZE = /\b(lengths?|sizes?|heights?|widths?|weights?|depths?|thickness|diameter|circumference|measure\w*|inch(es)?|feet|foot size|cm|centimet(er|re)s?|how (long|tall|big|wide|thick|heavy|high|small|short))\b/i;

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const wordsIn = (text: string) => text.split(/\s+/).length;

/** One request for each line of the box. A line that is only a list of short names counts as one for each name. */
function split(rules: string): string[] {
  return rules.split("\n").flatMap((line) => {
    const text = line.replace(/^\s*([-*\u2022]|\d+[.)])\s*/, "").trim();
    const names = text.split(/[,;]\s*/).filter(Boolean);
    return names.length > 1 && names.every((name) => wordsIn(name) <= 4) ? names : text ? [text] : [];
  });
}

/** What the box asks for. */
export function requestsIn(rules = ""): Request[] {
  const all = [...new Map(split(rules).map((text) => [text.toLowerCase(), text])).values()];
  return all.slice(0, MOST).map((text, i) => {
    // A long line is an instruction, so the model names the answer itself.
    const name = wordsIn(text) <= 4 ? capital(text.replace(/[.:]+$/, "")) : "";
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
    return { key: `asked_${i + 1}${slug && `_${slug}`}`, name, text, size: SIZE.test(text) };
  });
}
