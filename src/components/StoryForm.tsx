"use client";

import Link from "next/link";
import { useState } from "react";
import { saveStory } from "@/app/actions";
import type { Character, MasterPrompt, Story, Style } from "@/lib/types";
import { Creativity } from "./Creativity";
import { EditorForm } from "./EditorForm";
import { Personalities } from "./Personalities";

type Props = {
  story: Pick<Story, "id" | "title" | "promptId" | "styleId" | "characterIds" | "personalities" | "showPictures" | "creativity">;
  characters: Pick<Character, "id" | "name" | "everywhere" | "alternates">[];
  prompts: Pick<MasterPrompt, "id" | "title">[];
  styles: Pick<Style, "id" | "name">[];
};

export function StoryForm({ story, characters, prompts, styles }: Props) {
  const [cast, setCast] = useState(story.characterIds);
  const [chosen, setChosen] = useState(story.personalities);
  return (
    <EditorForm id={story.id} save={saveStory} saveLabel="Save changes" base="/stories">
      <label>
        Title
        <input name="title" required maxLength={200} defaultValue={story.title} autoComplete="off" />
      </label>
      <label>
        Master prompt
        <select name="promptId" defaultValue={story.promptId ?? ""}>
          <option value="">None</option>
          {prompts.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title}
            </option>
          ))}
        </select>
      </label>
      <label>
        Writing style
        <select name="styleId" defaultValue={story.styleId ?? ""}>
          <option value="">None</option>
          {styles.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      <fieldset>
        <legend>Characters in this chat</legend>
        {characters.length === 0 && (
          <p className="muted">
            You have no characters yet. <Link href="/characters">Add a character</Link>
          </p>
        )}
        {characters.map((c) => (
          <label key={c.id} className="check">
            <input
              type="checkbox"
              name="characterIds"
              value={c.id}
              disabled={c.everywhere === 1}
              checked={c.everywhere === 1 || cast.includes(c.id)}
              onChange={(e) => setCast(e.target.checked ? [...cast, c.id] : cast.filter((id) => id !== c.id))}
            />
            {c.name}{c.everywhere === 1 && ", in every story"}
          </label>
        ))}
      </fieldset>
      <Personalities cast={characters.filter((c) => c.everywhere === 1 || cast.includes(c.id))} chosen={chosen} onChange={setChosen} />
      <Creativity saved={story.creativity} />
      <label className="check">
        <input type="checkbox" name="showPictures" defaultChecked={story.showPictures === 1} />
        Show character photos and videos in new replies
      </label>
    </EditorForm>
  );
}
