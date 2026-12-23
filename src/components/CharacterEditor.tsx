"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { deleteCharacter, saveCharacter } from "@/app/actions";
import type { Character, Photo, PublicModel } from "@/lib/types";
import { Alternates } from "./Alternates";
import { DeleteButton } from "./DeleteButton";
import { EditorForm } from "./EditorForm";
import { PhotoFolder } from "./PhotoFolder";

type Props = { character?: Character; photos?: Photo[]; /** The photo that stands for them. */ portrait?: number; settings?: PublicModel; canUndo?: boolean };

export function CharacterEditor({ character, photos = [], portrait, settings, canUndo = false }: Props) {
  const saved = character?.appearance ?? "";
  const [appearance, setAppearance] = useState(saved);
  const [lastSaved, setLastSaved] = useState(saved);
  // Photo analysis and undo change the saved text, so show it.
  if (saved !== lastSaved) {
    setLastSaved(saved);
    setAppearance(saved);
  }
  const router = useRouter();
  return (
    <>
      <div className="who">
        {/* eslint-disable-next-line @next/next/no-img-element -- already resized by our own route */}
        {portrait !== undefined && <img src={`/api/photos/${portrait}?small`} alt="" />}
        <h2>{character?.name ?? "New character"}</h2>
      </div>
      <EditorForm
        id={character?.id}
        save={saveCharacter}
        saveLabel={character ? "Save changes" : "Add character"}
        base="/characters"
      >
        <label>
          Name
          <input name="name" required maxLength={200} defaultValue={character?.name} autoComplete="off" />
        </label>
        <label>
          Description
          <small>Age, background, role in the story.</small>
          <textarea name="description" rows={6} defaultValue={character?.description} />
        </label>
        <label>
          Appearance
          <small>Write it yourself, or have the AI write it from photos.</small>
          <textarea
            id="appearance"
            name="appearance"
            rows={6}
            value={appearance}
            onChange={(e) => setAppearance(e.target.value)}
          />
        </label>
        <label>
          Personality notes
          <small>How they talk, what they want, what they avoid.</small>
          <textarea name="personality" rows={6} defaultValue={character?.personality} />
        </label>
        <Alternates saved={character?.alternates ?? []} />
        <label>
          <span className="check">
            <input type="checkbox" name="everywhere" defaultChecked={character?.everywhere === 1} />
            Put this character in every story
          </span>
          <small>For someone general, like your usual male lead. They join every chat, old and new.</small>
        </label>
      </EditorForm>
      {character && settings ? (
        <PhotoFolder
          characterId={character.id}
          photos={photos}
          portrait={portrait}
          settings={settings}
          appearance={appearance}
          canUndo={canUndo}
        />
      ) : (
        <p className="muted">You can add a photo folder once the character is saved.</p>
      )}
      {character && (
        <DeleteButton
          label="Delete character"
          warning={`${character.name} will also be removed from every story's cast, and their photos deleted from this app. Text already written stays.`}
          action={() => deleteCharacter(character.id)}
          onDone={() => router.push("/characters")}
        />
      )}
    </>
  );
}
