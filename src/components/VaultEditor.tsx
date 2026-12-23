"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { deleteStoryPrompt, saveStoryPrompt } from "@/app/actions";
import type { StoryPrompt } from "@/lib/types";
import { CastPicker, type Face } from "./CastPicker";
import { DeleteButton } from "./DeleteButton";
import { EditorForm } from "./EditorForm";

export function VaultEditor({ prompt, characters }: { prompt?: StoryPrompt; characters: Face[] }) {
  const router = useRouter();
  const [cast, setCast] = useState(prompt?.characterIds ?? []);
  return (
    <>
      <div className="heading">
        <h2>{prompt?.title ?? "New story prompt"}</h2>
        {prompt && (
          <Link className="button" href={`/?vault=${prompt.id}`}>
            Start a chat with it
          </Link>
        )}
      </div>
      <EditorForm id={prompt?.id} save={saveStoryPrompt} saveLabel={prompt ? "Save changes" : "Save to vault"} base="/vault">
        <label>
          Story prompt
          <small>What you would send as the first message.</small>
          <textarea name="body" required rows={8} defaultValue={prompt?.body} />
        </label>
        <fieldset>
          <legend>Who is in it?</legend>
          {characters.length === 0 ? (
            <p className="muted">
              No characters yet. <Link href="/characters">Make one from a photo folder</Link> and attach it here later.
            </p>
          ) : (
            <CastPicker characters={characters} cast={cast} onChange={setCast} />
          )}
        </fieldset>
        <label>
          Name
          <small>Left empty, it is named after its first line.</small>
          <input name="title" maxLength={200} defaultValue={prompt?.title} autoComplete="off" />
        </label>
      </EditorForm>
      {prompt && (
        <DeleteButton
          label="Delete story prompt"
          warning="It will be gone from the vault. Chats started with it stay."
          action={() => deleteStoryPrompt(prompt.id)}
          onDone={() => router.push("/vault")}
        />
      )}
    </>
  );
}
