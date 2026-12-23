"use client";

import { useEffect, useState } from "react";
import type { BackupState } from "@/lib/types";
import { useAwake } from "./useAwake";

const LOST = "Couldn't reach the app. Check that it's still running.";
const when = (at: number) => new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

async function send(body?: object): Promise<BackupState | { error: string }> {
  try {
    const options = body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
    return await (await fetch("/api/backup", options)).json();
  } catch {
    return { error: LOST };
  }
}

export function BackupSection() {
  const [state, setState] = useState<BackupState | null>(null);
  const [folder, setFolder] = useState<string | null>(null);
  const [asking, setAsking] = useState("");
  const [doing, setDoing] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const awake = useAwake();

  useEffect(() => {
    void send().then((next) => ("backups" in next ? setState(next) : setError(next.error)));
  }, []);

  async function change(body: { action: string; name?: string; folder?: string }, done: string) {
    setDoing(body.action);
    setError("");
    setNote("");
    const next = await send(body);
    setDoing("");
    if (!("backups" in next)) return setError(next.error);
    // Everything on every page may have changed.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full reload also drops what this page remembers
    if (body.action === "restore") return window.location.assign("/");
    setState(next);
    setFolder(null);
    setNote(done);
  }

  const busy = doing !== "" || !awake;
  return (
    <section className="model" aria-labelledby="backups">
      <h2 id="backups">Backups</h2>
      <p className="muted">
        Your chats, characters and photos are copied once a day while the app is open. The ten newest backups are kept. API keys
        and phone codes aren&apos;t included.
      </p>
      {!state && !error && <p role="status">Looking for backups</p>}
      {state && (
        <>
          <form
            className="editor"
            onSubmit={(event) => {
              event.preventDefault();
              void change({ action: "folder", folder: folder ?? state.folder }, "Backed up to that folder.");
            }}
          >
            <label>
              Backup folder
              <small>
                Paste a folder on another drive, or one that OneDrive or Dropbox syncs, so your stories survive a broken drive.
                Leave it empty to keep backups with the app&apos;s data.
              </small>
              <input value={folder ?? state.folder} onChange={(e) => setFolder(e.target.value)} placeholder="D:\Backups" autoComplete="off" spellCheck={false} />
            </label>
            <div className="row">
              {folder !== null && folder.trim() !== state.folder && (
                <button className="primary" disabled={busy}>
                  {doing === "folder" ? "Backing up" : "Use this folder"}
                </button>
              )}
              <button type="button" disabled={busy} onClick={() => change({ action: "now" }, "Backed up.")}>
                {doing === "now" ? "Backing up" : "Back up now"}
              </button>
              <span role="status">{note}</span>
            </div>
          </form>
          {error && <p role="alert">{error}</p>}
          {state.error && <p role="alert">The latest backup failed. {state.error}</p>}
          <p className="muted">Saved in {state.home}</p>
          {state.backups.length === 0 && <p>No backups yet.</p>}
          <ul className="backups">
            {state.backups.map(({ name, at, chats }) => (
              <li key={name}>
                <span>
                  {when(at)}
                  <small>{chats === null ? "Can't be read" : `${chats} ${chats === 1 ? "chat" : "chats"}`}</small>
                </span>
                {asking === name ? (
                  <div className="confirm" role="group" aria-label={`Restore ${when(at)}`} onKeyDown={(e) => e.key === "Escape" && setAsking("")}>
                    <p>
                      Everything in the app goes back to how it was then. What you have now is backed up first, so you can return to it.
                    </p>
                    <button type="button" autoFocus onClick={() => setAsking("")}>
                      Keep things as they are
                    </button>
                    <button type="button" className="danger" disabled={busy} onClick={() => change({ action: "restore", name }, "")}>
                      {doing === "restore" ? "Restoring" : "Restore this backup"}
                    </button>
                  </div>
                ) : (
                  chats !== null && (
                    <button type="button" aria-label={`Restore ${when(at)}`} disabled={busy} onClick={() => setAsking(name)}>
                      Restore
                    </button>
                  )
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {!state && error && <p role="alert">{error}</p>}
    </section>
  );
}
