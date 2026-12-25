"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { deleteCharacter, saveCharacter } from "@/app/actions";
import type { AnalyzeEvent } from "@/app/api/analyze/route";
import { nameFromFolder } from "@/lib/folder-name";
import { MegaLink } from "./MegaLink";
import { postLines } from "./postLines";
import { isUsable, uploadPhotos } from "./uploadPhotos";
import { fetchModelStatus } from "./useModelStatus";
import { hasRoom } from "./room";

/** Turns a folder of photos into a finished character: named, filled with photos and described. */
export function FolderCharacter({ online }: { online: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [made, setMade] = useState<{ id: number; name: string } | null>(null);
  const [stopper, setStopper] = useState<AbortController | null>(null);

  async function build(files: File[]) {
    setError("");
    setMade(null);
    if (!files.some(isUsable)) return setError("That folder has no pictures or videos in it.");
    const folder = files[0].webkitRelativePath.split("/")[0];
    const name = nameFromFolder(folder);
    setBusy(`Creating ${name}`);
    const form = new FormData();
    form.set("name", name);
    const saved = await saveCharacter(form);
    if (!saved.ok) return setError(saved.error);
    const { id } = saved;
    const upload = await uploadPhotos(id, files, setBusy);
    if (upload.added === 0) {
      await deleteCharacter(id);
      return setError(upload.error);
    }
    // Online models cost money, so there the character's page shows the price and waits for a click.
    if (online || !(await fetchModelStatus("vision")).active) return router.push(`/characters/${id}`);

    // The photos are saved either way, and the character's page can describe them later.
    if (!(await hasRoom("vision"))) return router.push(`/characters/${id}`);

    setMade({ id, name });
    const controller = new AbortController();
    setStopper(controller);
    let problem = upload.error;
    try {
      await postLines<AnalyzeEvent>(
        "/api/analyze",
        { characterId: id, photoIds: [], appearance: "" },
        (event) => {
          if ("progress" in event) setBusy(event.progress);
          else if ("error" in event) problem = event.error;
        },
        controller.signal,
      );
    } catch {
      if (!controller.signal.aborted) problem = "Lost contact with the app. Check that it's still running.";
    }
    setStopper(null);
    if (problem) setError(problem);
    else router.push(`/characters/${id}`);
  }

  async function pick(event: React.ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const files = [...(input.files ?? [])];
    if (files.length === 0) return;
    try {
      await build(files);
    } catch {
      setError("Couldn't reach the app. Check that it's still running, then try again.");
    }
    input.value = "";
    setBusy("");
    router.refresh();
  }

  return (
    <section className="from-folder" aria-labelledby="folder-title">
      <h2 id="folder-title">Make a character from photos and videos</h2>
      <label>
        Folder of one character&apos;s photos and short videos
        <small>
          The folder&apos;s name becomes the character&apos;s name.{" "}
          {online
            ? "You'll see the price before they are analyzed."
            : "The AI then looks at them and writes their appearance."}
        </small>
        <input type="file" disabled={busy !== ""} onChange={pick} {...{ webkitdirectory: "" }} />
      </label>
      <p role="status">{busy}</p>
      {stopper && (
        <button type="button" onClick={() => stopper.abort()}>
          Stop and open the character
        </button>
      )}
      {error && <p role="alert">{error}</p>}
      {error && made && <Link href={`/characters/${made.id}`}>Open {made.name}</Link>}
      <MegaLink />
    </section>
  );
}
