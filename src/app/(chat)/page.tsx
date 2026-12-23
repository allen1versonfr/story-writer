import { connection } from "next/server";
import { NewChat } from "@/components/NewChat";
import { listFaces } from "@/lib/faces";
import { publicModel } from "@/lib/settings";
import { getSettings, getStory, getTaste, listFacts, listPrompts, listStories, listStoryPrompts, listStyles } from "@/lib/store";
import { tasteText } from "@/lib/taste";

export default async function Page({ searchParams }: { searchParams: Promise<{ vault?: string }> }) {
  await connection();
  const vaultId = Number((await searchParams).vault) || null;
  const last = getStory(listStories()[0]?.id ?? 0);
  return (
    <NewChat
      key={vaultId}
      vaultId={vaultId}
      vault={listStoryPrompts()}
      taste={tasteText(getTaste())}
      facts={listFacts()}
      characters={listFaces()}
      prompts={listPrompts()}
      lastPromptId={last?.promptId ?? null}
      styles={listStyles()}
      lastStyleId={last?.styleId ?? null}
      words={last?.replyWords ?? 500}
      settings={publicModel(getSettings().writing)}
    />
  );
}
