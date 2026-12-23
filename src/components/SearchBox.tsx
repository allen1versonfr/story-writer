"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { plainTitle } from "@/lib/chat-title";
import type { Found } from "@/lib/types";

/** Finds chats by title, character or anything written in them. Shows the ordinary list until something is typed. */
export function SearchBox({ children }: { children: React.ReactNode }) {
  const [typed, setTyped] = useState("");
  const [result, setResult] = useState<{ words: string; found: Found[] | null }>({ words: "", found: [] });
  const words = typed.trim();

  useEffect(() => {
    if (words.length < 2) return;
    const old = new AbortController();
    // Waits for a pause in typing.
    const timer = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(words)}`, { signal: old.signal })
        .then((response) => response.json())
        .then(({ found }) => setResult({ words, found }))
        .catch(() => old.signal.aborted || setResult({ words, found: null }));
    }, 200);
    return () => {
      clearTimeout(timer);
      old.abort();
    };
  }, [words]);

  const ready = result.words === words;
  return (
    <>
      <input type="search" aria-label="Search chats" placeholder="Search chats" value={typed} maxLength={100} onChange={(e) => setTyped(e.target.value)} />
      {words.length < 2 ? (
        children
      ) : (
        <>
          <p role="status" className="muted">
            {!ready ? "Searching" : !result.found ? "Couldn't reach the app. Check that it's still running." : result.found.length === 0 && `Nothing with "${words}".`}
          </p>
          <ul>
            {(ready && result.found ? result.found : []).map(({ id, title, partId, snippet }) => (
              <li key={id}>
                <Link href={`/stories/${id}${partId ? `#part-${partId}` : ""}`}>
                  <span>{plainTitle(title)}</span>
                  {snippet && <small>{snippet}</small>}
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
