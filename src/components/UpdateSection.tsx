"use client";

import { useState } from "react";
import type { UpdateState } from "@/lib/types";
import { useUpdate } from "./useUpdate";

function status(state: UpdateState): string {
  if (state.step === "checking") return "Checking for updates";
  if (state.step === "downloading") return `Downloading version ${state.latest}: ${Math.floor(state.progress * 100)}%`;
  if (state.step === "installing") return `Installing version ${state.latest}. Story Writer closes and opens again by itself.`;
  if (state.available) return `Version ${state.latest} is available${state.size ? `, ${Math.round(state.size / 1e6)} MB` : ""}.`;
  if (state.error) return "";
  if (state.checked) return `You have the newest version. Checked ${new Date(state.checked).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}.`;
  return "Not checked yet.";
}

export function UpdateSection() {
  const { state, lost, send } = useUpdate();
  const [asked, setAsked] = useState(false);
  const [error, setError] = useState("");
  const working = asked || (state !== null && state.step !== "idle");

  async function act(body: { action: string; auto?: boolean }) {
    setAsked(true);
    setError(await send(body));
    setAsked(false);
  }

  return (
    <section className="model" aria-labelledby="updates">
      <h2 id="updates">Updates</h2>
      {state && (
        <>
          <p>{state.current ? `This is Story Writer ${state.current}.` : "This copy runs from its source code."}</p>
          <p role="status">{lost && state.step === "installing" ? "Story Writer is closing to update." : status(state)}</p>
          {(error || state.error) && <p role="alert">{error || state.error}</p>}
          {state.available && state.notes && (
            <details open>
              <summary>What&apos;s new in {state.latest}</summary>
              <p className="release-notes">{state.notes}</p>
            </details>
          )}
          <div className="row">
            {state.available &&
              (state.canInstall ? (
                <button type="button" className="primary" disabled={working} onClick={() => act({ action: "install" })}>
                  Update now
                </button>
              ) : (
                <a className="button" href={state.page} target="_blank" rel="noreferrer">
                  Download from GitHub
                </a>
              ))}
            <button type="button" disabled={working} onClick={() => act({ action: "check" })}>
              Check for updates
            </button>
          </div>
          {state.available && state.canInstall && (
            <p className="muted">Your chats, characters and photos are backed up first, then the app closes, updates and opens again.</p>
          )}
          <label className="check">
            <input type="checkbox" checked={state.auto} disabled={asked} onChange={(e) => act({ action: "auto", auto: e.target.checked })} />
            Check for updates automatically
          </label>
        </>
      )}
    </section>
  );
}
