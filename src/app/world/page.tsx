import type { Metadata } from "next";
import { connection } from "next/server";
import { FactEditor } from "@/components/FactEditor";
import { Shelf } from "@/components/Shelf";
import { listFacts } from "@/lib/store";

export const metadata: Metadata = { title: "World facts" };

export default async function Page() {
  await connection();
  const items = listFacts().map((item) => ({ id: item.id, label: item.name }));
  return (
    <Shelf title="World facts" base="/world" others={[{ href: "/vault", label: "Story prompts" }, { href: "/prompts", label: "Master prompts" }]} newLabel="New world fact" items={items} empty="No world facts yet. Add the first one here.">
      <FactEditor />
    </Shelf>
  );
}
