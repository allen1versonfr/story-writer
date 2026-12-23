import { listCharacters, listPortraits } from "./store.ts";

/** Every character with the photo that stands for them. */
export function listFaces() {
  const portraits = listPortraits();
  return listCharacters().map((c) => ({ ...c, portrait: portraits.get(c.id) ?? null }));
}
