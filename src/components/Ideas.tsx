"use client";

import { useEffect, useRef, useState } from "react";
import { dollars } from "@/lib/cost";
import { hasRoom } from "./room";

type Props = {
  chatId: number;
  /** What asking costs with an online model, or 0. */
  price: number;
  disabled: boolean;
  onAsking: (asking: boolean) => void;
  onPick: (idea: string) => void;
};

/** Suggests ways to go on. Picking one only fills the message box, so it can be changed before it is sent. */
export function Ideas({ chatId, price, disabled, onAsking, onPick }: Props) {
  const [ideas, setIdeas] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState<string[]>([]);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController>(null);

  useEffect(
    () => () => {
      request.current?.abort();
      onAsking(false);
    },
    [onAsking],
  );

  async function ask() {
    if (!(await hasRoom("writing"))) return;
    const controller = new AbortController();
    request.current = controller;
    setAsking(true);
    onAsking(true);
    setError("");
    const result = await fetch("/api/ideas", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chatId, seen }),
      signal: controller.signal,
    }).then(
      (response) => response.json(),
      () => ({ error: "Lost contact with the app. Check that it's still running." }),
    );
    if (request.current !== controller) return;
    request.current = null;
    setAsking(false);
    onAsking(false);
    if (controller.signal.aborted) return;
    if (result.error) return setError(result.error);
    setIdeas(result.ideas);
    setOpen(true);
    setSeen([...seen, ...result.ideas].slice(-9));
  }

  return (
    <div className="ideas">
      {open && (
        <ul aria-label="Ideas for what happens next">
          {ideas.map((idea) => (
            <li key={idea}>
              <button
                type="button"
                onClick={() => {
                  // Folded away, so the message and the story have the room.
                  setOpen(false);
                  onPick(idea);
                }}
              >
                {idea}
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="row">
        {asking ? (
          <>
            <p role="status" className="muted">
              Thinking of ideas
            </p>
            <button type="button" className="quiet" onClick={() => request.current?.abort()}>
              Cancel
            </button>
          </>
        ) : (
          <button type="button" className="quiet" disabled={disabled} onClick={ask}>
            {ideas.length > 0 ? "Other ideas" : "Get ideas"}
            {price > 0 && ` (about ${dollars(price)})`}
          </button>
        )}
        {ideas.length > 0 && !asking && (
          <button type="button" className="quiet" onClick={() => setOpen(!open)}>
            {open ? "Hide ideas" : "Show ideas"}
          </button>
        )}
      </div>
    </div>
  );
}
