"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { ImportState } from "@/lib/types";

const LOST = "Couldn't reach the app. Check that it's still running, then try again.";

/** Adds the photos behind a MEGA link to a character, or makes a new character from them. */
export function MegaLink({ characterId }: { characterId?: number }) {
  const router = useRouter();
  const [link, setLink] = useState("");
  const [state, setState] = useState<ImportState | null>(null);
  const [asked, setAsked] = useState(false);
  const [error, setError] = useState("");
  const running = state?.running ?? false;

  const check = useCallback(async () => {
    const next = await fetch("/api/mega").then((r) => r.json() as Promise<ImportState | null>, () => undefined);
    if (next !== undefined) setState(next);
  }, []);

  // Also picks up an import that was already going, such as after unlocking the phone.
  useEffect(() => {
    void Promise.resolve().then(check);
    if (!running) return;
    const timer = setInterval(() => void check(), 1500);
    return () => {
      clearInterval(timer);
      router.refresh();
    };
  }, [check, running, router]);

  async function send(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    try {
      const response = await fetch("/api/mega", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ link, characterId }),
      });
      const result = await response.json();
      if (!response.ok) return setError(result.error);
      setAsked(true);
      setLink("");
      setState(result);
    } catch {
      setError(LOST);
    }
  }

  const mine = state && (characterId === undefined ? running || asked : state.characterId === characterId);
  return (
    <form className="mega" onSubmit={send}>
      <label>
        {characterId === undefined ? "Or paste a MEGA link" : "Add from a MEGA link"}
        <small>Your computer downloads the photos and videos, so this works from your phone too.</small>
        <input
          value={link}
          onChange={(e) => setLink(e.target.value)}
          placeholder="https://mega.nz/folder/..."
          inputMode="url"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          required
          disabled={running}
        />
      </label>
      <div className="row">
        <button type="submit" disabled={running}>
          {characterId === undefined ? "Make a character from the link" : "Add from the link"}
        </button>
        {running && mine && (
          <button type="button" onClick={() => void fetch("/api/mega", { method: "DELETE" }).then(check, () => setError(LOST))}>
            Stop
          </button>
        )}
      </div>
      {mine && (
        <>
          <p role="status">{running ? state.text : state.note}</p>
          {running && <p className="muted">You can leave this page or lock your phone. It carries on.</p>}
          {state.error && <p role="alert">{state.error}</p>}
          {characterId === undefined && state.characterId !== null && (
            <Link href={`/characters/${state.characterId}`}>Open {state.name}</Link>
          )}
        </>
      )}
      {running && !mine && <p className="muted">Files from another link are being added right now.</p>}
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
