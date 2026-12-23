"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createChat } from "@/app/actions";
import { castOf } from "@/lib/cast";
import type { Fact, MasterPrompt, PublicModel, StoryPrompt, Style } from "@/lib/types";
import { CastPicker, type Face } from "./CastPicker";
import { Composer } from "./Composer";
import { Personalities } from "./Personalities";

type Props = {
  characters: Face[];
  vault: StoryPrompt[];
  /** The story prompt this chat starts from. */
  vaultId: number | null;
  prompts: MasterPrompt[];
  lastPromptId: number | null;
  styles: Style[];
  lastStyleId: number | null;
  words: number;
  taste: string;
  facts: Fact[];
  settings: PublicModel;
};

export function NewChat({ characters, vault, vaultId, prompts, lastPromptId, styles, lastStyleId, words, taste, facts, settings }: Props) {
  const opening = vault.find((p) => p.id === vaultId);
  const others = characters.filter((c) => !c.everywhere);
  const [cast, setCast] = useState<number[]>(opening ? opening.characterIds : others.length === 1 ? [others[0].id] : []);
  const [promptId, setPromptId] = useState(lastPromptId);
  const [styleId, setStyleId] = useState(lastStyleId);
  const router = useRouter();
  const [error, setError] = useState("");
  const [personalities, setPersonalities] = useState<Record<number, number>>({});
  const chosen = castOf(characters, cast, personalities);

  async function create(message: string) {
    setError("");
    const result = await createChat(message, cast, promptId, personalities, styleId).catch(() => null);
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
          <Personalities cast={chosen} chosen={personalities} onChange={setPersonalities} />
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
          <label>
            Writing style
            <select value={styleId ?? ""} onChange={(e) => setStyleId(Number(e.target.value) || null)}>
              <option value="">None</option>
              {styles.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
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
        style={styles.find((s) => s.id === styleId) ?? null}
        taste={taste}
        facts={facts}
        savedMessage={opening?.body ?? ""}
        savedWords={words}
        spent={0}
        busy={false}
        create={create}
      />
    </div>
  );
}
