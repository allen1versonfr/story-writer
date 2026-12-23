"use client";

import { useCallback, useEffect, useState } from "react";
import type { UpdateState } from "@/lib/types";

/** Follows the updater: closely while it works, otherwise now and then. Null on a phone and until the first answer. */
export function useUpdate() {
  const [state, setState] = useState<UpdateState | null>(null);
  const [lost, setLost] = useState(false);
  const working = state !== null && state.step !== "idle";
  const waiting = state !== null && state.auto && state.checked === 0;

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/update");
      if (response.ok) setState(await response.json());
      setLost(false);
    } catch {
      setLost(true);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(refresh);
    const timer = setInterval(refresh, working ? 700 : waiting ? 4000 : 60_000);
    return () => clearInterval(timer);
  }, [refresh, working, waiting]);

  /** Returns what went wrong, or "". */
  const send = useCallback(async (body: { action: string; auto?: boolean }): Promise<string> => {
    try {
      const response = await fetch("/api/update", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const result = await response.json();
      if (!response.ok) return result.error;
      setState(result);
      return "";
    } catch {
      return "Couldn't reach the app. Check that it's still running.";
    }
  }, []);

  return { state, lost, send };
}
