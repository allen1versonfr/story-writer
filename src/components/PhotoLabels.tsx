"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { LabelState } from "@/lib/types";
import { count } from "./uploadPhotos";

/** Labels the rest of a folder in the background. Without a label a photo is never shown in a story. */
export function PhotoLabels({ characterId, unlabeled }: { characterId: number; unlabeled: number }) {
  const router = useRouter();
  const [state, setState] = useState<LabelState | null>(null);
  const running = state?.running ?? false;

  useEffect(() => {
    const check = () =>
      fetch(`/api/labels?character=${characterId}`).then(async (response) => setState(await response.json()), () => {});
    void check();
    const timer = setInterval(check, running ? 3000 : 15_000);
    return () => {
      clearInterval(timer);
      // Shows the new labels once a run ends.
      if (running) router.refresh();
    };
  }, [characterId, running, router]);

  const send = (body: object) =>
    fetch("/api/labels", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then(
      async (response) => setState(await response.json()),
      () => setState((before) => before && { ...before, error: "Couldn't reach the app. Check that it's still running." }),
    );

  const left = state?.left ?? unlabeled;
  if (left === 0 && !state?.error) return null;
  return (
    <div className="status">
      <p role="status">
        {running
          ? `${state!.text}. This goes on in the background, and waits whenever you write.`
          : `${count(left)} not labeled yet, so stories can't use ${left === 1 ? "it" : "them"}.`}
      </p>
      {state?.error && <p role="alert">{state.error}</p>}
      <button type="button" onClick={() => send({ characterId, stop: running })}>
        {running ? "Stop labeling" : `Label ${count(left)}`}
      </button>
    </div>
  );
}
