import type { Metadata } from "next";
import { connection } from "next/server";
import { Shelf } from "@/components/Shelf";
import { VaultEditor } from "@/components/VaultEditor";
import { listFaces } from "@/lib/faces";
import { listStoryPrompts } from "@/lib/store";
import { otherLists } from "@/lib/vault-lists";

export const metadata: Metadata = { title: "Story prompts" };

export default async function Page() {
  await connection();
  const items = listStoryPrompts().map((item) => ({ id: item.id, label: item.title }));
  return (
    <Shelf title="Story prompts" base="/vault" others={otherLists("/vault")} newLabel="New story prompt" items={items} empty="No story prompts yet. Write one here, or press Save to vault under a message in a chat.">
      <VaultEditor characters={listFaces()} />
    </Shelf>
  );
}
