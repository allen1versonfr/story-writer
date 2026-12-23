"use client";

import Link from "next/link";
import { saveStory } from "@/app/actions";
import type { Character, MasterPrompt, Story } from "@/lib/types";
import { EditorForm } from "./EditorForm";

type Props = {
  story: Pick<Story, "id" | "title" | "promptId" | "characterIds" | "showPictures">;
  characters: Pick<Character, "id" | "name" | "everywhere">[];
  prompts: Pick<MasterPrompt, "id" | "title">[];
};

export function StoryForm({ story, characters, prompts }: Props) {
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
              defaultChecked={c.everywhere === 1 || story.characterIds.includes(c.id)}
            />
            {c.name}{c.everywhere === 1 && ", in every story"}
          </label>
        ))}
      </fieldset>
      <label className="check">
        <input type="checkbox" name="showPictures" defaultChecked={story.showPictures === 1} />
        Show character photos and videos in new replies
      </label>
    </EditorForm>
  );
}
