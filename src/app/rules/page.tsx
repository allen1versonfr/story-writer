import type { Metadata } from "next";
import { connection } from "next/server";
import { saveTaste } from "@/app/actions";
import { EditorForm } from "@/components/EditorForm";
import { getTaste } from "@/lib/store";

export const metadata: Metadata = { title: "Rules" };

export default async function Page() {
  await connection();
  const { rules, looks, learned, learning } = getTaste();
  return (
    <div className="narrow">
      <h1>Rules</h1>
      <p className="muted">Your rules and what the app learned go with every message in every chat.</p>
      {/* Starts over when something new was learned, so the page never saves an old list over it. */}
      <EditorForm key={JSON.stringify([rules, looks, learned, learning])} id={1} save={saveTaste} saveLabel="Save rules" base="/rules">
        <label>
          Your rules
          <small>Anything the writer must always do or avoid. They come before a master prompt.</small>
          <textarea name="rules" rows={8} defaultValue={rules} placeholder={"Get straight to the action.\nNever write what my character says."} />
        </label>
        <label>
          What to include in descriptions
          <small>
            One thing per line, such as hair length. Each gets its own line in descriptions made from photos, and sizes are the
            AI&apos;s best guess. For a character you already have, press Update description on their page. Chest, hip and bottom
            sizes are never guessed from photos: type those into the character&apos;s appearance yourself.
          </small>
          <textarea name="looks" rows={5} maxLength={1500} defaultValue={looks} placeholder={"Hair length\nFinger length\nHeight in feet\nWhich animal they remind you of"} />
        </label>
        <label>
          Learned from you
          <small>
            One per line. Added when a message, an edit or a &quot;Try again&quot; shows how you like stories written. Change or
            delete any of them.
          </small>
          <textarea name="learned" rows={8} defaultValue={learned.join("\n")} placeholder="Nothing yet" />
        </label>
        <label className="check">
          <input type="checkbox" name="learning" defaultChecked={learning} />
          Keep learning from what I write
        </label>
      </EditorForm>
    </div>
  );
}
