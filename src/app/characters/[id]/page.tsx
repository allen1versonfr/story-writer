import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CharacterEditor } from "@/components/CharacterEditor";
import { Shelf } from "@/components/Shelf";
import { publicModel } from "@/lib/settings";
import { appearanceBefore, getSettings, listCharacters, listPhotos, listPortraits } from "@/lib/store";

export const metadata: Metadata = { title: "Characters" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const all = listCharacters();
  const character = all.find((item) => item.id === id);
  if (!character) notFound();
  const items = all.map((item) => ({ id: item.id, label: item.name }));
  return (
    <Shelf title="Characters" base="/characters" newLabel="New character" items={items} current={id} empty="">
      <CharacterEditor key={id} character={character} photos={listPhotos(id)} portrait={listPortraits().get(id)} settings={publicModel(getSettings().vision)} canUndo={appearanceBefore(id) !== null} />
    </Shelf>
  );
}
