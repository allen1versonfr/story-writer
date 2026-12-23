import type { Metadata } from "next";
import { connection } from "next/server";
import { Shelf } from "@/components/Shelf";
import { StyleLessons } from "@/components/StyleLessons";
import { publicModel } from "@/lib/settings";
import { getSettings, listStyles } from "@/lib/store";
import { otherLists } from "@/lib/vault-lists";

export const metadata: Metadata = { title: "Writing styles" };

export default async function Page() {
  await connection();
  const items = listStyles().map((item) => ({ id: item.id, label: item.name }));
  return (
    <Shelf title="Writing styles" base="/styles" others={otherLists("/styles")} newLabel="New writing style" items={items} empty="No writing styles yet. Learn the first one here.">
      <h2>Learn from stories</h2>
      <p className="muted">
        Add stories you like, from Grok or anywhere else. The app works out how they are written, so your chats can be written that
        way too. It copies the style, not the plot.
      </p>
      <StyleLessons settings={publicModel(getSettings().writing)} />
    </Shelf>
  );
}
