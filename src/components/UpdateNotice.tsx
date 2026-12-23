"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { useUpdate } from "./useUpdate";

/** Tells about a new version on every page but Settings, which has the details. */
export function UpdateNotice() {
  const { state } = useUpdate();
  const [later, setLater] = useState("");
  const settings = usePathname() === "/settings";
  if (!state?.available || state.latest === later || settings) return null;
  return (
    <aside className="update-notice" aria-label="Update">
      <p>Story Writer {state.latest} is available.</p>
      <Link href="/settings#updates">See what&apos;s new and update</Link>
      <button type="button" className="quiet" onClick={() => setLater(state.latest)}>
        Later
      </button>
    </aside>
  );
}
