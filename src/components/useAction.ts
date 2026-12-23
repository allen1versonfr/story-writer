"use client";

import { useState, useTransition } from "react";
import type { Result } from "@/app/actions";

/** Runs a server action, tracking whether it is busy and why it failed. */
export function useAction() {
  const [busy, startTransition] = useTransition();
  const [error, setError] = useState("");

  function run(action: () => Promise<Result>, onDone?: (id: number) => void) {
    setError("");
    startTransition(async () => {
      try {
        const result = await action();
        if (result.ok) onDone?.(result.id);
        else setError(result.error);
      } catch {
        setError("Couldn't reach the app. Check that it's still running, then try again.");
      }
    });
  }

  return { busy, error, setError, run };
}
