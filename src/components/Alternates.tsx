"use client";

import { useState } from "react";
import type { Alternate } from "@/lib/types";

type Draft = Partial<Alternate> & { key: string };

const drafts = (saved: Alternate[]): Draft[] => saved.map((a) => ({ ...a, key: `saved ${a.id}` }));

/** Other personalities for the same character. Each chat picks one. */
export function Alternates({ saved }: { saved: Alternate[] }) {
  const [list, setList] = useState(() => drafts(saved));
  const [lastSaved, setLastSaved] = useState(saved);
  const [added, setAdded] = useState(0);
  // New ones get their id on saving. Without it, saving again would add them twice.
  if (JSON.stringify(saved) !== JSON.stringify(lastSaved)) {
    setLastSaved(saved);
    setList(drafts(saved));
  }
  return (
    <fieldset className="alternates">
      <legend>Alternate personalities</legend>
      <small>Same person, different side. You pick one per chat, and it replaces the notes above there.</small>
      {list.map((a) => (
        <div key={a.key}>
          <input type="hidden" name="alternateId" value={a.id ?? ""} />
          <label>
            Name
            <input name="alternateName" required maxLength={100} defaultValue={a.name} placeholder="After the war" autoComplete="off" />
          </label>
          <label>
            Personality notes
            <textarea name="alternateNotes" required rows={4} defaultValue={a.notes} />
          </label>
          <button
            type="button"
            className="quiet"
            onClick={() => setList(list.filter((other) => other.key !== a.key))}
          >
            Remove this personality
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => {
          setList([...list, { key: `new ${added}` }]);
          setAdded(added + 1);
        }}
      >
        Add a personality
      </button>
    </fieldset>
  );
}
