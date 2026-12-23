"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Result } from "@/app/actions";
import { useAwake } from "./useAwake";
import { useAction } from "./useAction";

type Props = {
  id?: number;
  save: (form: FormData) => Promise<Result>;
  saveLabel: string;
  /** Where to go after creating something, e.g. "/characters". */
  base: string;
  children: React.ReactNode;
};

export function EditorForm({ id, save, saveLabel, base, children }: Props) {
  const router = useRouter();
  const { busy, error, run } = useAction();
  const awake = useAwake();
  const [saved, setSaved] = useState(false);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    // Handled here, not with <form action>, because React would clear the fields when saving fails.
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSaved(false);
    run(
      () => save(form),
      (newId) => (id ? setSaved(true) : router.push(`${base}/${newId}`)),
    );
  }

  return (
    <form className="editor" onSubmit={submit} onChange={() => setSaved(false)}>
      {id && <input type="hidden" name="id" value={id} />}
      {children}
      <div className="row">
        <button className="primary" disabled={busy || !awake}>
          {busy ? "Saving" : saveLabel}
        </button>
        <span role="status">{saved && "Saved"}</span>
      </div>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
