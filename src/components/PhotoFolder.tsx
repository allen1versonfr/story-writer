"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { deletePhotos, setPortrait, undoAppearance } from "@/app/actions";
import type { AnalyzeEvent } from "@/app/api/analyze/route";
import { dollars, estimateAnalysis, MAX_DESCRIBED, pickPhotos } from "@/lib/cost";
import { count, countOf, isVideo, MOMENTS } from "@/lib/media";
import { shortName } from "@/lib/models";
import type { Photo, PublicModel } from "@/lib/types";
import { DeleteButton } from "./DeleteButton";
import { MegaLink } from "./MegaLink";
import { PhotoLabels } from "./PhotoLabels";
import { postLines } from "./postLines";
import { uploadPhotos } from "./uploadPhotos";
import { useAction } from "./useAction";
import { useModelStatus } from "./useModelStatus";
import { hasRoom } from "./room";

type Props = {
  characterId: number;
  photos: Photo[];
  portrait?: number;
  settings: PublicModel;
  /** The text in the form, which may not be saved yet. */
  appearance: string;
  canUndo: boolean;
};

export function PhotoFolder({ characterId, photos, portrait, settings, appearance, canUndo }: Props) {
  const router = useRouter();
  const [ticked, setTicked] = useState<number[]>([]);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [stopper, setStopper] = useState<AbortController | null>(null);
  const undo = useAction();
  const main = useAction();
  const { status } = useModelStatus("vision");
  const chosen = ticked.filter((id) => photos.some((photo) => photo.id === id));
  const selection = chosen.length > 0 ? photos.filter((photo) => chosen.includes(photo.id)) : photos;
  const selected = selection.length;
  // Photos chosen by hand are looked at again; the whole folder skips those already seen.
  const fresh = chosen.length > 0 ? selection : photos.filter((photo) => !photo.looks);
  const toLookAt = fresh.length;
  const looksAt = (some: Photo[]) => some.reduce((sum, photo) => sum + (isVideo(photo.file) ? MOMENTS : 1), 0);
  const pictures = looksAt(fresh);
  const described = pickPhotos(photos);
  const online = settings.service === "online";
  const model = shortName(status?.active ?? settings.model);

  async function upload(event: React.ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const files = [...(input.files ?? [])];
    setNote("");
    setError("");
    const result = await uploadPhotos(characterId, files, setBusy);
    input.value = "";
    setBusy("");
    setNote(result.note);
    setError(result.error);
    router.refresh();
  }

  async function analyze(again = false) {
    if (!(await hasRoom("vision"))) return;
    const controller = new AbortController();
    setStopper(controller);
    setBusy(`Waking up ${model}`);
    setNote("");
    setError("");
    try {
      await postLines<AnalyzeEvent>(
        "/api/analyze",
        { characterId, photoIds: again ? [] : chosen, appearance, again },
        (event) => {
          if ("progress" in event) setBusy(event.progress);
          else if ("error" in event) setError(event.error);
          else {
            const { photos: used, cost, costExact, unanswered } = event.done;
            const missing = unanswered.length > 0 ? ` No answer for: ${unanswered.join(", ")}.` : "";
            const price = cost > 0 ? ` It cost ${costExact ? "" : "about "}${dollars(cost)}.` : "";
            setNote(`Appearance ${again ? "updated" : "written"} from ${!again && used === selected ? countOf(selection) : again ? countOf(described) : count(used)} and saved to this character.${price}${missing}`);
          }
        },
        controller.signal,
      );
    } catch {
      if (controller.signal.aborted) setNote("Stopped. What it already looked at is remembered.");
      else setError("Lost contact with the app. Check that it's still running, then try again.");
    }
    setStopper(null);
    setBusy("");
    router.refresh();
  }

  return (
    <section className="photos" aria-labelledby="photos-title">
      <h2 id="photos-title">Photos and videos</h2>
      <p className="muted">
        Copied into this app, so your originals stay where they are. Videos longer than a minute keep only their first minute.{" "}
        {photos.length > 0 && "To update them, add a newer folder or MEGA link: pictures already here are skipped, even resized or re-saved ones. "}
        {online && `Analyzing sends smaller copies to ${new URL(settings.baseUrl).host}.`}
      </p>
      <div className="pair">
        <label>
          Add a whole folder
          <input type="file" disabled={busy !== ""} onChange={upload} {...{ webkitdirectory: "" }} />
        </label>
        <label>
          Add photos or videos
          <input type="file" multiple accept="image/*,video/*,.mkv" disabled={busy !== ""} onChange={upload} />
        </label>
      </div>
      <MegaLink characterId={characterId} />
      <p role="status">{busy || note}</p>
      {error && <p role="alert">{error}</p>}
      {canUndo && !busy && (
        <button type="button" disabled={undo.busy} onClick={() => undo.run(() => undoAppearance(characterId, appearance), () => setNote("Appearance swapped back. Press undo again to reverse that."))}>
          Undo appearance change
        </button>
      )}
      {undo.error && <p role="alert">{undo.error}</p>}
      {photos.length > 0 && (
        <>
          <div className="row">
            <p className="muted">Tap a picture to choose it. Then you can make it the main photo, or remove it.</p>
            {chosen.length < photos.length && (
              <button type="button" onClick={() => setTicked(photos.map((photo) => photo.id))}>
                Choose all {photos.length}
              </button>
            )}
          </div>
          <ul>
            {photos.map((photo) => (
              <li key={photo.id}>
                <label>
                  {/* eslint-disable-next-line @next/next/no-img-element -- already resized by our own route */}
                  <img src={`/api/photos/${photo.id}?small`} alt={photo.name} loading="lazy" />
                  <span className="check">
                    <input
                      type="checkbox"
                      checked={chosen.includes(photo.id)}
                      onChange={(e) =>
                        setTicked(e.target.checked ? [...chosen, photo.id] : chosen.filter((id) => id !== photo.id))
                      }
                    />
                    Choose
                  </span>
                  {photo.id === portrait && <strong>Main photo</strong>}
                </label>
                {photo.note && <p className="label">{photo.note}</p>}
                <a href={`/api/photos/${photo.id}`} target="_blank" rel="noreferrer">
                  {isVideo(photo.file) ? "Play video" : "Open full size"}
                </a>
              </li>
            ))}
          </ul>
          {chosen.length > 0 && !busy && (
            <div className="chosen" role="group" aria-label="Chosen photos">
              <p role="status">{countOf(selection)} chosen</p>
              <div className="row">
                {chosen.length === 1 && chosen[0] !== portrait && (
                  <button
                    type="button"
                    disabled={main.busy}
                    onClick={() =>
                      main.run(
                        () => setPortrait(chosen[0]),
                        () => setTicked([]),
                      )
                    }
                  >
                    Make main photo
                  </button>
                )}
                <button type="button" onClick={() => setTicked([])}>
                  Choose none
                </button>
                <DeleteButton
                  key={chosen.join()}
                  label={`Remove ${countOf(selection)}`}
                  warning="This removes the app's copies, also from stories that show them. Your original files aren't touched."
                  action={() => deletePhotos(chosen)}
                />
              </div>
              {main.error && <p role="alert">{main.error}</p>}
            </div>
          )}
          {!online && !busy && <PhotoLabels characterId={characterId} unlabeled={photos.filter((photo) => !photo.note).length} />}
          <div className="estimate">
            <p>
              <strong>{online ? `About ${dollars(estimateAnalysis(settings, pictures, selected))}` : "Free"}</strong> to analyze{" "}
              {countOf(selection)}
              {toLookAt < selected && `, ${toLookAt === 0 ? "all" : selected - toLookAt} seen before`}.{" "}
              {chosen.length === 0 && "Choose some to use only those."}
            </p>
            {online && settings.reasoning !== "none" && <p>Any thinking is billed on top.</p>}
            <p className="muted">
              {model} labels each one, so stories can show the ones that fit, and writes the appearance above
              {selected > MAX_DESCRIBED && ` from ${MAX_DESCRIBED} of them`}. You can undo the new appearance.
            </p>
          </div>
          {stopper ? (
            <button type="button" onClick={() => stopper.abort()}>
              Stop analyzing
            </button>
          ) : !status || status.active ? (
            <button type="button" disabled={busy !== "" || !status} onClick={() => analyze()}>
              {chosen.length > 0 ? `Analyze ${countOf(selection)}` : "Analyze everything here"}
            </button>
          ) : (
            <p>
              {status.problem} <Link href="/settings">Open Settings</Link>
            </p>
          )}
          {!stopper && status?.active && appearance.trim() && chosen.length === 0 && photos.some((photo) => photo.looks) && (
            <div className="status">
              <button type="button" disabled={busy !== ""} onClick={() => analyze(true)}>
                Update description
              </button>
              <p className="muted">
                Looks at {countOf(described)} again and replaces the appearance above with a fuller one, including anything you typed there. You can undo it.
                {online && ` About ${dollars(estimateAnalysis(settings, looksAt(described), photos.length))}.`}
              </p>
            </div>
          )}
        </>
      )}
    </section>
  );
}
