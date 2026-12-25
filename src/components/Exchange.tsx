"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { branchChat, deletePart, keepMessage, updatePart } from "@/app/actions";
import { dollars } from "@/lib/cost";
import type { Part } from "@/lib/types";
import { DeleteButton } from "./DeleteButton";
import { readAloud, stopReading, useReadAloud } from "./readAloud";
import { Rewrite } from "./Rewrite";
import type { StoryPhoto } from "./StoryPicture";
import { StoryText } from "./StoryText";
import { useAction } from "./useAction";
import { hasRoom } from "./room";

type Props = { part: Part; number: number; photos: StoryPhoto[]; onRetry?: (feedback: string) => void };

/** One message and the reply to it. */
export function Exchange({ part, number, photos, onRetry }: Props) {
  const router = useRouter();
  const [finding, setFinding] = useState(false);
  const [found, setFound] = useState("");
  const [retrying, setRetrying] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [kept, setKept] = useState(false);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(part.text);
  const [rewriting, setRewriting] = useState(false);
  const { busy, error, setError, run } = useAction();
  const { partId: reading, voices } = useReadAloud();
  const isRead = reading === part.id;

  async function findPhotos() {
    if (!(await hasRoom("writing"))) return;
    setFinding(true);
    setFound("");
    const result = await fetch("/api/write", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ partId: part.id }),
    }).then(
      (response) => response.json(),
      () => ({ error: "Lost contact with the app. Check that it's still running." }),
    );
    setFound(result.error ?? (result.found ? "" : "None of the labeled photos fit this reply."));
    setFinding(false);
    router.refresh();
  }

  return (
    <article className="exchange" id={`part-${part.id}`} aria-label={`Message ${number} and its reply`}>
      <p className="said">{part.instruction || "Carry on"}</p>
      <div>
        {editing ? (
          <>
            <Rewrite partId={part.id} text={text} onChange={setText} onBusy={setRewriting} />
            {error && <p role="alert">{error}</p>}
            <div className="row">
              <button
                type="button"
                className="primary"
                disabled={busy || rewriting}
                onClick={() => run(() => updatePart(part.id, text), () => setEditing(false))}
              >
                {busy ? "Saving" : "Save reply"}
              </button>
              <button
                type="button"
                disabled={rewriting}
                onClick={() => {
                  setError("");
                  setEditing(false);
                }}
              >
                Cancel
              </button>
            </div>
          </>
        ) : (
          <>
            <StoryText text={part.text} pictures={part.pictures} photos={photos} partId={part.id} />
            <div className="row tools">
              <button
                type="button"
                className="quiet"
                onClick={() => {
                  if (isRead) stopReading();
                  setText(part.text);
                  setEditing(true);
                }}
              >
                Edit
              </button>
              {onRetry && (
                <button type="button" className="quiet" aria-expanded={retrying} onClick={() => setRetrying(!retrying)}>
                  Try again
                </button>
              )}
              {(voices.length > 0 || isRead) && (
                <button type="button" className="quiet" onClick={() => (isRead ? stopReading() : readAloud(part.id, part.text))}>
                  {isRead ? "Stop reading" : "Read aloud"}
                </button>
              )}
              <button
                type="button"
                className="quiet"
                disabled={busy}
                onClick={() =>
                  run(
                    () => branchChat(part.id),
                    (id) => router.push(`/stories/${id}`),
                  )
                }
              >
                Branch from here
              </button>
              {part.pictures.length === 0 && photos.some((photo) => photo.note) && (
                <button type="button" className="quiet" disabled={finding} onClick={findPhotos}>
                  {finding ? "Looking for photos that fit" : "Find photos"}
                </button>
              )}
              {part.instruction && (
                <button type="button" className="quiet" disabled={busy || kept} onClick={() => run(() => keepMessage(part.id), () => setKept(true))}>
                  {kept ? "Saved to vault" : "Save to vault"}
                </button>
              )}
              <DeleteButton
                label="Delete"
                warning="This message and its reply will be gone, and the AI won't remember them."
                action={() => deletePart(part.id)}
              />
              {part.cost > 0 && (
                <span className="muted">
                  {part.costExact ? "Cost" : "Cost about"} {dollars(part.cost)}
                </span>
              )}
            </div>
            {retrying && onRetry && (
              <form
                className="retry"
                onSubmit={(event) => {
                  event.preventDefault();
                  onRetry(feedback.trim());
                }}
              >
                <label>
                  What should change?
                  <small>Can be empty. The app remembers what this says about your taste.</small>
                  <input value={feedback} maxLength={600} onChange={(e) => setFeedback(e.target.value)} />
                </label>
                <button className="primary">Write it again</button>
              </form>
            )}
            {error && <p role="alert">{error}</p>}
            {found && <p role="status">{found}</p>}
          </>
        )}
      </div>
    </article>
  );
}
