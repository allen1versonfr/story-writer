/**
 * How much a chat's writing may surprise, from 1 to 5. The middle one sends nothing, so the model keeps the setting its
 * makers chose. min_p drops the least likely words, which keeps the bold end from falling apart.
 */
const LEVELS = [
  { name: "Steady", about: "Predictable, and closest to your rules." },
  { name: "Fairly steady", about: "A little more careful than usual." },
  { name: "Balanced", about: "The model's own setting." },
  { name: "Bolder", about: "More unusual words and turns." },
  { name: "Surprising", about: "Takes the most risks, and makes the most mistakes." },
];
const TEMPERATURES = [0.4, 0.6, undefined, 1, 1.2];

export const USUAL = 3;
export const MOST = LEVELS.length;

const place = (level: number) => Math.min(MOST, Math.max(1, Math.round(level) || USUAL));

export const levelOf = (level: number) => LEVELS[place(level) - 1];
export const temperatureOf = (level: number) => TEMPERATURES[place(level) - 1];
