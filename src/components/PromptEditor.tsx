"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { deletePrompt, savePrompt } from "@/app/actions";
import type { MasterPrompt } from "@/lib/types";
import { DeleteButton } from "./DeleteButton";
import { EditorForm } from "./EditorForm";

export function PromptEditor({ prompt }: { prompt?: MasterPrompt }) {
  const router = useRouter();
  const title = useRef<HTMLInputElement>(null);
  const [body, setBody] = useState(prompt?.body ?? "");
  const [fileError, setFileError] = useState("");

  async function load(event: React.ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    try {
      // fatal: a Word file or PDF should be refused, not turned into garbled text.
      setBody(new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()));
      setFileError("");
      if (title.current && !title.current.value) title.current.value = file.name.replace(/\.[^.]+$/, "");
    } catch {
      setFileError("That file isn't plain text. Save it as .txt or .md, or paste the text instead.");
    }
    input.value = "";
  }

  return (
    <>
      <h2>{prompt?.title ?? "New master prompt"}</h2>
      <EditorForm
        id={prompt?.id}
        save={savePrompt}
        saveLabel={prompt ? "Save changes" : "Save master prompt"}
        base="/prompts"
      >
        <label>
          Name
          <input ref={title} name="title" required maxLength={200} defaultValue={prompt?.title} autoComplete="off" />
        </label>
        <label>
          Load from a text file
          <small>Replaces the text below. Nothing is saved until you save it.</small>
          <input type="file" accept=".txt,.md,text/plain,text/markdown" onChange={load} />
        </label>
        {fileError && <p role="alert">{fileError}</p>}
        <label>
          Rules for the AI
          <small>Included in full every time you ask for the next part.</small>
          <textarea name="body" required rows={18} value={body} onChange={(e) => setBody(e.target.value)} />
        </label>
      </EditorForm>
      {prompt && (
        <DeleteButton
          label="Delete master prompt"
          warning="Stories using it will keep their text but have no master prompt."
          action={() => deletePrompt(prompt.id)}
          onDone={() => router.push("/prompts")}
        />
      )}
    </>
  );
}
