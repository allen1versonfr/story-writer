import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Composer } from "@/components/Composer";
import { DeleteStory } from "@/components/DeleteStory";
import { StoryNotes } from "@/components/StoryNotes";
import { StoryForm } from "@/components/StoryForm";
import { Thread } from "@/components/Thread";
import { castOf } from "@/lib/cast";
import { plainTitle } from "@/lib/chat-title";
import { isWriting } from "@/lib/generate";
import { isNoting, partsToNote } from "@/lib/memory";
import { tasteText } from "@/lib/taste";
import { isVideo } from "@/lib/media";
import { publicModel } from "@/lib/settings";
import { getSettings, getStory, getTaste, listCharacters, listFacts, listPhotos, listPortraits, listPrompts, listStyles } from "@/lib/store";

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
  const styles = listStyles();
  const portraits = listPortraits();
  const cast = castOf(characters, chat.characterIds, chat.personalities);
  const photos = cast.flatMap((c) => listPhotos(c.id).map(({ id, note, file }) => ({ id, note, characterId: c.id, name: c.name, video: isVideo(file) })));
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
              const portrait = portraits.get(c.id);
              return (
                <li key={c.id}>
                  <Link href={`/characters/${c.id}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- already resized by our own route */}
                    {portrait && <img src={`/api/photos/${portrait}?small`} alt="" />}
                    {c.name}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
        <details className="setup">
          <summary>Chat settings</summary>
          <StoryForm story={chat} characters={characters} prompts={prompts} styles={styles} />
          {/* Starts over when the app has written new notes, so the page never saves old ones over them. */}
          <StoryNotes key={chat.memory} story={chat} behind={partsToNote(chat).length > 0} writing={isNoting(chat.id)} busy={busy} />
          {chat.parts.length > 0 && (
            <div className="saving">
              <p>
                Save this story as a file
                <small>Only the story, without your messages.</small>
              </p>
              <div className="row">
                <a className="button" download href={`/api/export?chat=${chat.id}`}>
                  With pictures
                </a>
                <a className="button" download href={`/api/export?chat=${chat.id}&as=text`}>
                  Plain text
                </a>
              </div>
            </div>
          )}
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
        style={styles.find((s) => s.id === chat.styleId) ?? null}
        memory={{ text: chat.memory, upto: chat.memoryUpto }}
        taste={tasteText(getTaste())}
        facts={listFacts()}
        savedMessage={chat.draftInstruction}
        savedWords={chat.replyWords}
        spent={chat.spent}
        busy={busy}
      />
    </div>
  );
}
