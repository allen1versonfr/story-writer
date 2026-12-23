import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FactEditor } from "@/components/FactEditor";
import { Shelf } from "@/components/Shelf";
import { listFacts } from "@/lib/store";

export const metadata: Metadata = { title: "World facts" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const all = listFacts();
  const fact = all.find((item) => item.id === id);
  if (!fact) notFound();
  const items = all.map((item) => ({ id: item.id, label: item.name }));
  return (
    <Shelf title="World facts" base="/world" others={[{ href: "/vault", label: "Story prompts" }, { href: "/prompts", label: "Master prompts" }]} newLabel="New world fact" items={items} current={id} empty="">
      <FactEditor key={id} fact={fact} />
    </Shelf>
  );
}
