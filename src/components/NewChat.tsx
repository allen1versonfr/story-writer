"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createChat } from "@/app/actions";
import { castOf } from "@/lib/cast";
import type { MasterPrompt, PublicModel, StoryPrompt } from "@/lib/types";
import { CastPicker, type Face } from "./CastPicker";
import { Composer } from "./Composer";

type Props = {
  characters: Face[];
  vault: StoryPrompt[];
  /** The story prompt this chat starts from. */
  vaultId: number | null;
  prompts: MasterPrompt[];
  lastPromptId: number | null;
  words: number;
  taste: string;
  settings: PublicModel;
};

export function NewChat({ characters, vault, vaultId, prompts, lastPromptId, words, taste, settings }: Props) {
  const opening = vault.find((p) => p.id === vaultId);
  const others = characters.filter((c) => !c.everywhere);
  const [cast, setCast] = useState<number[]>(opening ? opening.characterIds : others.length === 1 ? [others[0].id] : []);
  const [promptId, setPromptId] = useState(lastPromptId);
  const router = useRouter();
  const [error, setError] = useState("");
  const chosen = castOf(characters, cast);

  async function create(message: string) {
    setError("");
    const result = await createChat(message, cast, promptId).catch(() => null);
    if (result?.ok) return result.id;
    setError(result?.error ?? "Couldn't reach the app. Check that it's still running, then try again.");
    return null;
  }

  return (
    <div className="conversation">
      <div className="thread">
        <div className="start">
          <h1>New chat</h1>
          {vault.length > 0 && (
            <label>
              Story prompt
              <select value={opening?.id ?? ""} onChange={(e) => router.push(e.target.value ? `/?vault=${e.target.value}` : "/")}>
                <option value="">Write my own</option>
                {vault.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            </label>
          )}
          <fieldset>
            <legend>Who is in it?</legend>
            {characters.length === 0 && (
              <p className="muted">
                No characters yet. <Link href="/characters">Make one from a photo folder</Link>, or start without.
              </p>
            )}
            <CastPicker characters={characters} cast={cast} onChange={setCast} />
          </fieldset>
          <label>
            Master prompt
            <select value={promptId ?? ""} onChange={(e) => setPromptId(Number(e.target.value) || null)}>
              <option value="">None</option>
              {prompts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          </label>
          {error && <p role="alert">{error}</p>}
        </div>
      </div>
      <Composer
        settings={settings}
        masterPrompt={prompts.find((p) => p.id === promptId) ?? null}
        characters={chosen}
        parts={[]}
        taste={taste}
        savedMessage={opening?.body ?? ""}
        savedWords={words}
        spent={0}
        busy={false}
        create={create}
      />
    </div>
  );
}
