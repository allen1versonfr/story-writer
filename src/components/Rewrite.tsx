"use client";

import { useEffect, useRef, useState } from "react";
import { hasRoom } from "./room";

const WISHES = ["Make it shorter", "Add more detail", "Use more dialogue"];

type Props = { partId: number; text: string; onChange: (text: string) => void; onBusy: (busy: boolean) => void };

/** The text box for editing a reply, where a selected passage can be rewritten by the AI. */
export function Rewrite({ partId, text, onChange, onBusy }: Props) {
  const box = useRef<HTMLTextAreaElement>(null);
  const [range, setRange] = useState({ start: 0, end: 0 });
  const [wish, setWish] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [before, setBefore] = useState<string | null>(null);
  // React's onSelect stays silent in a box that it focused itself, so this listens to the browser.
  useEffect(() => {
    const read = () => {
      const area = box.current;
      if (area && document.activeElement === area) setRange({ start: area.selectionStart, end: area.selectionEnd });
    };
    document.addEventListener("selectionchange", read);
    return () => document.removeEventListener("selectionchange", read);
  }, []);
  const selected = text.slice(range.start, range.end).trim() !== "";

  async function rewrite(wanted: string) {
    if (!(await hasRoom("writing"))) return;
    setBusy(true);
    onBusy(true);
    setError("");
    const { start, end } = range;
    const result = await fetch("/api/rewrite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ partId, text, start, end, wish: wanted }),
    }).then(
      (response) => response.json() as Promise<{ passage?: string; error?: string }>,
      () => ({ passage: undefined, error: "Lost contact with the app. Check that it's still running." }),
    );
    setBusy(false);
    onBusy(false);
    if (!result.passage) return setError(result.error ?? "Rewriting failed.");
    setBefore(text);
    onChange(text.slice(0, start) + result.passage + text.slice(end));
    const next = { start, end: start + result.passage.length };
    setRange(next);
    // After the new text is in the box, so the reader sees what changed.
    requestAnimationFrame(() => {
      box.current?.focus();
      box.current?.setSelectionRange(next.start, next.end);
    });
  }

  return (
    <>
      <label>
        Edit this reply
        <textarea
          ref={box}
          className="prose"
          rows={16}
          autoFocus
          readOnly={busy}
          value={text}
          onChange={(e) => {
            setBefore(null);
            onChange(e.target.value);
          }}
        />
      </label>
      <div className="rewrite">
        <p role="status">{busy ? "Rewriting the selected text" : selected ? "Rewrite the selected text:" : "Select some of the text to have the AI rewrite it."}</p>
        {selected && (
          <>
            <div className="row">
              {WISHES.map((w) => (
                <button key={w} type="button" disabled={busy} onClick={() => rewrite(w)}>
                  {w}
                </button>
              ))}
            </div>
            <div className="row own">
              <input
                aria-label="Or say what to change"
                placeholder="Or say what to change"
                maxLength={600}
                value={wish}
                onChange={(e) => setWish(e.target.value)}
              />
              <button type="button" disabled={busy || !wish.trim()} onClick={() => rewrite(wish.trim())}>
                Rewrite
              </button>
            </div>
          </>
        )}
        {before !== null && !busy && (
          <button
            type="button"
            onClick={() => {
              onChange(before);
              setBefore(null);
              setRange({ start: 0, end: 0 });
            }}
          >
            Undo rewrite
          </button>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </>
  );
}
