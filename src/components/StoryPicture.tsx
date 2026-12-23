"use client";

import { useState } from "react";
import { removePicture, swapPicture } from "@/app/actions";
import type { Picture } from "@/lib/types";
import { useAction } from "./useAction";

export type StoryPhoto = { id: number; note: string; characterId: number; name: string; video: boolean };

type Props = { partId?: number; picture: Picture; photos: StoryPhoto[] };

export function StoryPicture({ partId, picture, photos }: Props) {
  const [choosing, setChoosing] = useState(false);
  const { busy, error, run } = useAction();
  const shown = photos.find((photo) => photo.id === picture.photoId);
  const others = photos.filter((photo) => photo.id !== picture.photoId);
  const alt = shown ? `${shown.name}. ${shown.note}` : "A photo of a character no longer in this story";

  return (
    <figure className={choosing ? "choosing" : undefined}>
      {shown?.video ? (
        // Plays only when asked, so nothing moves or makes a sound while reading.
        <video
          src={`/api/photos/${picture.photoId}`}
          poster={`/api/photos/${picture.photoId}?small`}
          aria-label={`Video. ${alt}`}
          controls
          loop
          playsInline
          preload="none"
        />
      ) : (
        <a href={`/api/photos/${picture.photoId}`} target="_blank" rel="noreferrer">
          {/* eslint-disable-next-line @next/next/no-img-element -- already resized by our own route */}
          <img src={`/api/photos/${picture.photoId}?small`} alt={alt} loading="lazy" />
        </a>
      )}
      {/* Holds the place of the buttons, so nothing moves when they arrive. */}
      {partId === undefined && <figcaption className="row" aria-hidden />}
      {partId !== undefined && <figcaption className="row">
        {others.length > 0 && (
          <button type="button" className="quiet" aria-expanded={choosing} onClick={() => setChoosing(!choosing)}>
            {choosing ? "Keep this one" : "Swap"}
          </button>
        )}
        <button type="button" className="quiet" disabled={busy} onClick={() => run(() => removePicture(partId, picture.photoId))}>
          Remove
        </button>
      </figcaption>}
      {choosing && partId !== undefined && (
        <ul>
          {others.map((photo) => (
            <li key={photo.id}>
              <button
                type="button"
                disabled={busy}
                onClick={() => run(() => swapPicture(partId, picture.photoId, photo.id), () => setChoosing(false))}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- already resized by our own route */}
                <img src={`/api/photos/${photo.id}?small`} alt={`Use ${photo.video ? "video of " : ""}${photo.name}. ${photo.note}`} loading="lazy" />
                {photo.video && <small aria-hidden>Video</small>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert">{error}</p>}
    </figure>
  );
}
