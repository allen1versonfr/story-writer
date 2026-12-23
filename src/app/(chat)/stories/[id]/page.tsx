import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Composer } from "@/components/Composer";
import { DeleteStory } from "@/components/DeleteStory";
import { StoryForm } from "@/components/StoryForm";
import { Thread } from "@/components/Thread";
import { castOf } from "@/lib/cast";
import { plainTitle } from "@/lib/chat-title";
import { isWriting } from "@/lib/generate";
import { tasteText } from "@/lib/taste";
import { publicModel } from "@/lib/settings";
import { getSettings, getStory, getTaste, listCharacters, listPhotos, listPrompts } from "@/lib/store";

type Props = { params: Promise<{ id: string }> };

const find = async (params: Props["params"]) => getStory(Number((await params).id) || 0);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await find(params))?.title ?? "Chat not found" };
}

export default async function Page({ params }: Props) {
  const chat = await find(params);
  if (!chat) notFound();
  const characters = listCharacters();
  const prompts = listPrompts();
  const cast = castOf(characters, chat.characterIds);
  const photos = cast.flatMap((c) => listPhotos(c.id).map(({ id, note }) => ({ id, note, characterId: c.id, name: c.name })));
  const settings = publicModel(getSettings().writing);
  const busy = isWriting(chat.id);
  return (
    <div className="conversation" key={chat.id}>
      <header>
        <Link href="/" className="back">
          Chats
        </Link>
        <h1>{plainTitle(chat.title)}</h1>
        {cast.length > 0 && (
          <ul className="cast" aria-label="Characters">
            {cast.map((c) => {
              const portrait = photos.find((photo) => photo.characterId === c.id);
              return (
                <li key={c.id}>
                  <Link href={`/characters/${c.id}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- already resized by our own route */}
                    {portrait && <img src={`/api/photos/${portrait.id}?small`} alt="" />}
                    {c.name}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
        <details className="setup">
          <summary>Chat settings</summary>
          <StoryForm story={chat} characters={characters} prompts={prompts} />
          <DeleteStory id={chat.id} />
        </details>
      </header>
      <Thread chatId={chat.id} parts={chat.parts} photos={photos} words={chat.replyWords} settings={settings} busy={busy} />
      <Composer
        chatId={chat.id}
        settings={settings}
        masterPrompt={prompts.find((p) => p.id === chat.promptId) ?? null}
        characters={cast}
        parts={chat.parts}
        taste={tasteText(getTaste())}
        savedMessage={chat.draftInstruction}
        savedWords={chat.replyWords}
        spent={chat.spent}
        busy={busy}
      />
    </div>
  );
}
