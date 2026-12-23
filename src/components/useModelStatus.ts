"use client";

import { useCallback, useEffect, useState } from "react";
import { MODELS_CHANGED } from "./SetupBanner";
import type { ModelStatus, Role } from "@/lib/types";

const LOST: ModelStatus = {
  active: null,
  running: false,
  problem: "Couldn't check the model. Is the app still running?",
  installed: [],
  missing: [],
};

export const fetchModelStatus = (role: Role): Promise<ModelStatus> =>
  fetch(`/api/models?role=${role}`)
    .then((response) => response.json() as Promise<ModelStatus>)
    .catch(() => LOST);

/** Whether the saved model can answer right now. Checked on opening and whenever the window comes back into view. */
export function useModelStatus(role: Role) {
  const [status, setStatus] = useState<ModelStatus | null>(null);

  const check = useCallback(() => fetchModelStatus(role).then(setStatus), [role]);

  useEffect(() => {
    void check();
    const again = () => void (document.visibilityState === "visible" && check());
    document.addEventListener("visibilitychange", again);
    window.addEventListener(MODELS_CHANGED, check);
    return () => {
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener(MODELS_CHANGED, check);
    };
  }, [check]);

  return { status, check };
}
