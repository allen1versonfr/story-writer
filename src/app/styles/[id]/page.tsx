import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Shelf } from "@/components/Shelf";
import { StyleEditor } from "@/components/StyleEditor";
import { publicModel } from "@/lib/settings";
import { getSettings, listStyles } from "@/lib/store";
import { otherLists } from "@/lib/vault-lists";

export const metadata: Metadata = { title: "Writing styles" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const all = listStyles();
  const style = all.find((item) => item.id === id);
  if (!style) notFound();
  const items = all.map((item) => ({ id: item.id, label: item.name }));
  return (
    <Shelf title="Writing styles" base="/styles" others={otherLists("/styles")} newLabel="New writing style" items={items} current={id} empty="">
      <StyleEditor key={id} style={style} settings={publicModel(getSettings().writing)} />
    </Shelf>
  );
}
