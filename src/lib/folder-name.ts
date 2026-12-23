/** Turns a folder's name into a character's: "mara_vane" becomes "Mara Vane". */
export function nameFromFolder(folder: string): string {
  const words = folder.replace(/\.\w{3,4}$/, "").replace(/[_-]+/g, " ").trim().slice(0, 200) || "New character";
  return words.replace(/(^|\s)\p{Ll}/gu, (start) => start.toUpperCase());
}
