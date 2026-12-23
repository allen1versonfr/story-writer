import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Shelf } from "@/components/Shelf";
import { VaultEditor } from "@/components/VaultEditor";
import { listFaces } from "@/lib/faces";
import { listStoryPrompts } from "@/lib/store";
import { otherLists } from "@/lib/vault-lists";

export const metadata: Metadata = { title: "Story prompts" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const all = listStoryPrompts();
  const prompt = all.find((item) => item.id === id);
  if (!prompt) notFound();
  const items = all.map((item) => ({ id: item.id, label: item.title }));
  return (
    <Shelf title="Story prompts" base="/vault" others={otherLists("/vault")} newLabel="New story prompt" items={items} current={id} empty="">
      <VaultEditor key={id} prompt={prompt} characters={listFaces()} />
    </Shelf>
  );
}
