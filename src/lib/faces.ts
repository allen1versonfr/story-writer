import { listCharacters, listPhotos } from "./store.ts";

/** Every character with the photo that stands for them. */
export const listFaces = () => listCharacters().map((c) => ({ ...c, portrait: listPhotos(c.id)[0]?.id ?? null }));
