import type { Metadata } from "next";
import { connection } from "next/server";
import { CharacterEditor } from "@/components/CharacterEditor";
import { FolderCharacter } from "@/components/FolderCharacter";
import { Shelf } from "@/components/Shelf";
import { getSettings, listCharacters } from "@/lib/store";

export const metadata: Metadata = { title: "Characters" };

export default async function Page() {
  await connection();
  const items = listCharacters().map((item) => ({ id: item.id, label: item.name }));
  return (
    <Shelf title="Characters" base="/characters" newLabel="New character" items={items} empty="No characters yet. Add the first one here.">
      <FolderCharacter online={getSettings().vision.service === "online"} />
      <CharacterEditor />
    </Shelf>
  );
}
