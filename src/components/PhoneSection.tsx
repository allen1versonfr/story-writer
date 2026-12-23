"use client";

import { useCallback, useEffect, useState } from "react";
import type { PhoneState } from "@/lib/types";

type Reply = PhoneState & { qr: string | null; error: string };

export function PhoneSection() {
  const [state, setState] = useState<Reply | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [changing, setChanging] = useState(false);
  const [lost, setLost] = useState(false);

  const ask = useCallback(async (change?: { code: string } | { on: boolean }) => {
    const options = change && {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(change),
    };
    try {
      const reply = (await (await fetch("/api/phone", options)).json()) as Reply;
      setState(reply);
      setLost(false);
      return !reply.error;
    } catch {
      setLost(true);
      return false;
    }
  }, []);

  const live = state?.running && state.on;
  useEffect(() => {
    void Promise.resolve().then(() => ask());
    if (!live) return;
    // Shows a phone as soon as it links.
    const timer = setInterval(() => void ask(), 4000);
    return () => clearInterval(timer);
  }, [ask, live]);

  async function change(what: { code: string } | { on: boolean }) {
    setBusy(true);
    if ((await ask(what)) && "code" in what) {
      setCode("");
      setChanging(false);
    }
    setBusy(false);
  }

  if (!state) return lost ? <p role="alert">Couldn&apos;t reach the app. Check that it&apos;s still running.</p> : null;
  const picking = !state.hasCode || changing;
  return (
    <section className="model phone" aria-labelledby="phone-title">
      <h2 id="phone-title">Phone</h2>
      <p className="muted">
        Use Story Writer in your phone&apos;s browser while both are on the same Wi-Fi and this app is open. Phones need
        your code once.
      </p>
      {live && state.address && !changing && (
        <div className="scan">
          {/* Made by our own server from its own address. */}
          <div className="qr" role="img" aria-label={`QR code for ${state.address}`} dangerouslySetInnerHTML={{ __html: state.qr ?? "" }} />
          <div>
            <p>Scan this with your phone&apos;s camera, or type:</p>
            <p className="address">{state.address}</p>
            <p role="status">
              {state.phones === 0 ? "No phone linked yet." : `${state.phones} ${state.phones === 1 ? "phone" : "phones"} linked.`}
            </p>
            <p className="muted">
              If Windows asks about network access, allow it. Only do this on Wi-Fi you trust: the connection isn&apos;t encrypted.
            </p>
          </div>
        </div>
      )}
      {live && !state.address && <p role="alert">This computer isn&apos;t connected to a network.</p>}
      {picking && (
        <form
          className="editor"
          onSubmit={(event) => {
            event.preventDefault();
            void change({ code });
          }}
        >
          <label>
            {state.hasCode ? "New code" : "Choose a code"}
            <small>
              At least 6 characters. It stays the same until you change it.
              {state.hasCode && " Changing it signs out every phone."}
            </small>
            <input value={code} onChange={(e) => setCode(e.target.value)} required minLength={6} maxLength={100} autoComplete="off" spellCheck={false} />
          </label>
          <div className="row">
            <button type="submit" className="primary" disabled={busy}>
              {state.hasCode ? "Save new code" : "Turn on phone access"}
            </button>
            {changing && (
              <button type="button" onClick={() => setChanging(false)}>
                Cancel
              </button>
            )}
          </div>
        </form>
      )}
      {!picking && (
        <div className="row">
          <button type="button" disabled={busy} onClick={() => change({ on: !state.on })}>
            {state.on ? "Turn off phone access" : "Turn on phone access"}
          </button>
          <button type="button" onClick={() => setChanging(true)}>
            Change code
          </button>
        </div>
      )}
      {state.error && <p role="alert">{state.error}</p>}
      {lost && <p role="alert">Couldn&apos;t reach the app. Check that it&apos;s still running.</p>}
    </section>
  );
}
