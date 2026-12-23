import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PromptEditor } from "@/components/PromptEditor";
import { Shelf } from "@/components/Shelf";
import { listPrompts } from "@/lib/store";

export const metadata: Metadata = { title: "Master prompts" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const all = listPrompts();
  const prompt = all.find((item) => item.id === id);
  if (!prompt) notFound();
  const items = all.map((item) => ({ id: item.id, label: item.title }));
  return (
    <Shelf title="Master prompts" base="/prompts" others={[{ href: "/vault", label: "Story prompts" }, { href: "/world", label: "World facts" }]} newLabel="New master prompt" items={items} current={id} empty="">
      <PromptEditor key={id} prompt={prompt} />
    </Shelf>
  );
}
