import type { Metadata } from "next";
import { connection } from "next/server";
import { PromptEditor } from "@/components/PromptEditor";
import { Shelf } from "@/components/Shelf";
import { listPrompts } from "@/lib/store";

export const metadata: Metadata = { title: "Master prompts" };

export default async function Page() {
  await connection();
  const items = listPrompts().map((item) => ({ id: item.id, label: item.title }));
  return (
    <Shelf title="Master prompts" base="/prompts" others={[{ href: "/vault", label: "Story prompts" }, { href: "/world", label: "World facts" }]} newLabel="New master prompt" items={items} empty="No master prompts yet. Paste or upload one here.">
      <PromptEditor />
    </Shelf>
  );
}
