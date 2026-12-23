"use client";

import { useRouter } from "next/navigation";
import { deleteFact, saveFact } from "@/app/actions";
import type { Fact } from "@/lib/types";
import { DeleteButton } from "./DeleteButton";
import { EditorForm } from "./EditorForm";

export function FactEditor({ fact }: { fact?: Fact }) {
  const router = useRouter();
  return (
    <>
      <h2>{fact?.name ?? "New world fact"}</h2>
      <p className="muted">
        A place, group, object or piece of history. The AI is told about it only when its words come up in your message or the last two
        replies, so you can keep many without filling its memory.
      </p>
      <EditorForm id={fact?.id} save={saveFact} saveLabel={fact ? "Save changes" : "Add world fact"} base="/world">
        <label>
          Name
          <input name="name" required maxLength={200} defaultValue={fact?.name} autoComplete="off" />
        </label>
        <label>
          What the AI should know
          <textarea name="body" required rows={6} defaultValue={fact?.body} />
        </label>
        <label>
          Words that bring it up
          <small>Separated by commas. Left empty, the name does.</small>
          <input name="keys" maxLength={500} defaultValue={fact?.keys} autoComplete="off" />
        </label>
      </EditorForm>
      {fact && (
        <DeleteButton
          label="Delete world fact"
          warning="The AI won't be told about it anymore. Stories already written stay."
          action={() => deleteFact(fact.id)}
          onDone={() => router.push("/world")}
        />
      )}
    </>
  );
}
