"use client";

import { useRouter } from "next/navigation";
import { deleteStyle, saveStyle } from "@/app/actions";
import type { PublicModel, Style } from "@/lib/types";
import { DeleteButton } from "./DeleteButton";
import { EditorForm } from "./EditorForm";
import { SavedText } from "./SavedText";
import { StyleLessons } from "./StyleLessons";

export function StyleEditor({ style, settings }: { style: Style; settings: PublicModel }) {
  const router = useRouter();
  const { passages } = style;
  return (
    <>
      <h2>{style.name}</h2>
      <p className="muted">Pick it when you start a chat, or under Chat settings in one you already have.</p>
      <EditorForm id={style.id} save={saveStyle} saveLabel="Save changes" base="/styles">
        <label>
          Name
          <input name="name" required maxLength={200} defaultValue={style.name} autoComplete="off" />
        </label>
        <label>
          Style guide
          <small>Sent with every message in chats that use this style. Change anything that isn&apos;t what you like about it.</small>
          <SavedText name="guide" required rows={14} maxLength={6000} saved={style.guide} />
        </label>
        {passages.length > 0 && (
          <label>
            <span className="check">
              <input type="checkbox" name="examples" defaultChecked={style.examples === 1} />
              Also show the writer short examples
            </span>
            <small>
              Each message comes with the two passages closest to the scene, out of {passages.length}. Turn this off if people or
              phrases from those stories turn up in yours.
            </small>
          </label>
        )}
      </EditorForm>
      {passages.length > 0 && (
        <details>
          <summary>See the {passages.length === 1 ? "example" : `${passages.length} examples`}</summary>
          <div className="examples">
            {passages.map((passage) => (
              <blockquote key={passage}>{passage}</blockquote>
            ))}
          </div>
        </details>
      )}
      <section className="more-stories" aria-labelledby="more-title">
        <h2 id="more-title">Learn from more stories</h2>
        <p className="muted">Rewrites the guide from what it says now and the new stories.</p>
        <StyleLessons style={{ id: style.id, name: style.name }} settings={settings} />
      </section>
      <DeleteButton
        label="Delete writing style"
        warning="Chats that use it go back to the usual style. Text already written stays."
        action={() => deleteStyle(style.id)}
        onDone={() => router.push("/styles")}
      />
    </>
  );
}
