"use client";

import { useState } from "react";
import type { Result } from "@/app/actions";
import { useAction } from "./useAction";

type Props = { label: string; warning: string; action: () => Promise<Result>; onDone?: () => void };

export function DeleteButton({ label, warning, action, onDone }: Props) {
  const [asking, setAsking] = useState(false);
  const { busy, error, run } = useAction();

  if (!asking) {
    return (
      <button type="button" className="quiet" onClick={() => setAsking(true)}>
        {label}
      </button>
    );
  }
  return (
    <div className="confirm" role="group" aria-label={label} onKeyDown={(e) => e.key === "Escape" && setAsking(false)}>
      <p>{warning}</p>
      <button type="button" autoFocus onClick={() => setAsking(false)}>
        Keep it
      </button>
      <button type="button" className="danger" disabled={busy} onClick={() => run(action, onDone)}>
        {busy ? "Deleting" : "Delete for good"}
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
