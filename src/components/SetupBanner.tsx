"use client";

import { useCallback, useEffect, useState } from "react";
import type { SetupState } from "@/lib/types";

export const MODELS_CHANGED = "models-changed";

/** Offers to install everything the app needs, on every page until it's done. */
export function SetupBanner() {
  const [state, setState] = useState<SetupState | null>(null);
  const [finished, setFinished] = useState(false);
  const running = state?.running ?? false;

  const check = useCallback(
    () => fetch("/api/setup").then((r) => r.json() as Promise<SetupState>).then(setState, () => {}),
    [],
  );

  useEffect(() => {
    void check();
    window.addEventListener(MODELS_CHANGED, check);
    return () => window.removeEventListener(MODELS_CHANGED, check);
  }, [check]);

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(async () => {
      const next = await fetch("/api/setup").then((r) => r.json() as Promise<SetupState>, () => null);
      if (!next) return;
      setState(next);
      if (!next.running) {
        setFinished(next.needs.length === 0);
        window.dispatchEvent(new Event(MODELS_CHANGED));
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [running]);

  const send = (method: "POST" | "DELETE") => fetch("/api/setup", { method }).then(check, () => {});

  if (!state || (!running && state.needs.length === 0)) {
    return finished ? (
      <p className="setup-banner" role="status">
        Everything is installed. You&apos;re ready to write.
      </p>
    ) : null;
  }

  const size = state.needs.every((n) => n.gb !== null) ? state.needs.reduce((sum, n) => sum + n.gb!, 0) : null;
  return (
    <section className="setup-banner" aria-label="Setup">
      {running ? (
        <>
          <p>{state.text}. You can keep using the app, but don&apos;t close it.</p>
          <progress aria-label="Setup progress" value={state.share} />
          <button type="button" onClick={() => send("DELETE")}>
            Pause
          </button>
        </>
      ) : (
        <>
          <p>
            <strong>One step left.</strong> The app needs {state.needs.map((n) => n.name).join(" and ")}
            {size ? `, a ${size.toFixed(1)} GB download` : ""}. It installs everything itself.
          </p>
          {state.error && <p role="alert">{state.error}</p>}
          <button type="button" className="primary" onClick={() => send("POST")}>
            Set everything up
          </button>
        </>
      )}
    </section>
  );
}
