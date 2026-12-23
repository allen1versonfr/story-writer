"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { rewriteNotes, saveNotes } from "@/app/actions";
import type { Story } from "@/lib/types";
import { useAction } from "./useAction";

type Props = {
  story: Pick<Story, "id" | "memory" | "memoryState">;
  /** True when part of the chat should be in the notes and isn't yet. */
  behind: boolean;
  writing: boolean;
  /** True while a reply is being written, which goes first. */
  busy: boolean;
};

/** What the writer is told about the parts of a chat that no longer fit in its memory. */
export function StoryNotes({ story, behind, writing, busy }: Props) {
  const router = useRouter();
  const [text, setText] = useState(story.memory);
  const { busy: saving, error, run } = useAction();

  useEffect(() => {
    if (!writing) return;
    const timer = setInterval(async () => {
      const state = await fetch(`/api/notes?chat=${story.id}`).then((r) => r.json(), () => null);
      if (state && !state.writing) router.refresh();
    }, 3000);
    return () => clearInterval(timer);
  }, [writing, story.id, router]);

  const locked = saving || writing || busy;
  return (
    <form
      className="editor notes"
      onSubmit={(event) => {
        event.preventDefault();
        run(() => saveNotes(story.id, text));
      }}
    >
      <label>
        Story notes
        <small>
          When a chat outgrows the model&apos;s memory, the app notes down what happened in the oldest part and sends that instead.
          Correct anything that&apos;s wrong.
        </small>
        <textarea
          rows={story.memory ? 12 : 3}
          value={text}
          readOnly={writing}
          placeholder={behind ? "Not written yet" : "Empty, because this whole chat still fits"}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      {story.memoryState === "stale" && (
        <p role="alert">You changed or deleted a message these notes cover, so they may be out of date. Correct them, or have them written again.</p>
      )}
      <div className="row">
        {text !== story.memory && (
          <button className="primary" disabled={locked}>
            {saving ? "Saving" : "Save notes"}
          </button>
        )}
        {(story.memory || behind) && (
          <button type="button" disabled={locked} onClick={() => run(() => rewriteNotes(story.id))}>
            {story.memory ? "Write them again" : "Write notes now"}
          </button>
        )}
        <span role="status">{writing ? "Writing notes. You can carry on with the story meanwhile." : story.memoryState === "edited" && text === story.memory && "Saved with your changes"}</span>
      </div>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
