"use client";

import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef } from "react";
import { shortName } from "@/lib/models";
import type { Part, PublicModel } from "@/lib/types";
import { Exchange } from "./Exchange";
import { joinReply, startReply, stopReply, useReplies } from "./liveReplies";
import { readAloud, stopReading, useReadAloud } from "./readAloud";
import type { StoryPhoto } from "./StoryPicture";
import { StoryText } from "./StoryText";
import { useModelStatus } from "./useModelStatus";
import { hasRoom } from "./room";

/** The first paragraph in view and how far down it sits, so pictures added above it don't move it. */
type Place = { index: number; top: number } | null;

const linesOf = (view: HTMLElement) => [...view.querySelectorAll<HTMLElement>(".prose > p")];

function placeIn(view: HTMLElement): Place {
  const top = view.getBoundingClientRect().top;
  const lines = linesOf(view);
  const index = lines.findIndex((line) => line.getBoundingClientRect().bottom > top);
  return index < 0 ? null : { index, top: lines[index].getBoundingClientRect().top - top };
}

function returnTo(view: HTMLElement, place: Place) {
  const line = place && linesOf(view)[place.index];
  if (!line) return;
  const moved = line.getBoundingClientRect().top - view.getBoundingClientRect().top - place.top;
  if (Math.abs(moved) > 1) view.scrollTop += moved;
}

type Props = {
  chatId: number;
  parts: Part[];
  photos: StoryPhoto[];
  words: number;
  settings: PublicModel;
  /** True while the app is working on this chat, even if this page didn't ask for it. */
  busy: boolean;
};

export function Thread({ chatId, parts, photos, words, settings, busy }: Props) {
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null);
  const fresh = useRef<HTMLElement>(null);
  const opened = useRef(false);
  const reading = useRef<Place>(null);
  const live = useReplies().get(chatId);
  const { status } = useModelStatus("writing");
  const writing = live?.status === "writing";
  // A finished reply stays on screen until the saved one has arrived to take its place.
  const showLive = writing || (live?.status === "done" && !parts.some((part) => part.id === live.partId));
  const elsewhere = busy && !writing;
  const shown = showLive ? parts.filter((part) => part.id !== live?.replaces && part.id !== live?.partId) : parts;

  useEffect(() => {
    if (live && !writing) router.refresh();
  }, [live, writing, router]);

  useEffect(() => {
    if (!elsewhere) return;
    const join = () => void joinReply(chatId).then((joined) => joined || router.refresh());
    join();
    const timer = setInterval(join, 2000);
    return () => clearInterval(timer);
  }, [elsewhere, chatId, router]);

  const { error: readingError, reading: voice } = useReadAloud();
  const followed = useRef(false);

  useEffect(() => {
    if (writing) followed.current = true;
    else if (followed.current) {
      followed.current = false;
      // A reply that was stopped is probably not the one to listen to.
      if (voice.auto && live?.status === "done" && live.partId !== null && !live.note.startsWith("Stopped")) readAloud(live.partId, live.text);
    }
  }, [writing, live, voice.auto]);

  useEffect(() => stopReading, []);

  const notePlace = () => void (reading.current = placeIn(box.current!));
  const keepPlace = () => returnTo(box.current!, reading.current);

  useLayoutEffect(() => returnTo(box.current!, reading.current), [live?.pictures, parts]);

  // A chat opens at its end or at a search result, and a new reply starts at the top of the view. After that only the reader scrolls.
  useEffect(() => {
    const view = box.current!;
    if (writing && fresh.current) view.scrollTop += fresh.current.getBoundingClientRect().top - view.getBoundingClientRect().top - 12;
    else if (!opened.current) {
      // A search result opens at the reply it was found in.
      const found = window.location.hash && document.getElementById(window.location.hash.slice(1));
      if (found) found.scrollIntoView();
      else view.scrollTop = view.scrollHeight;
    }
    opened.current = true;
    reading.current = placeIn(view);
  }, [writing]);

  const waiting = `Waiting for ${shortName(status?.active ?? settings.model)}${settings.service === "online" ? "" : ". Loading it can take a minute the first time."}`;
  return (
    <div className="thread" ref={box} onScroll={notePlace} onLoadCapture={keepPlace} tabIndex={0} role="region" aria-label="Conversation">
      {shown.map((part, i) => (
        <Exchange
          key={part.id}
          part={part}
          number={i + 1}
          photos={photos}
          onRetry={i === parts.length - 1 && !busy ? async (feedback) => {
            if (await hasRoom("writing")) void startReply(chatId, part.instruction, words, part.id, feedback);
          } : undefined}
        />
      ))}
      {showLive && live && (
        <article className="exchange fresh" aria-label="New reply" ref={fresh}>
          <p className="said">{live.message || "Carry on"}</p>
          {live.text && <StoryText text={live.text} pictures={live.pictures} photos={photos} />}
          <p role="status" className="muted">
            {live.reconnecting
              ? "Reconnecting to your computer. It keeps writing in the meantime."
              : live.text
                ? live.partId === null
                  ? "Writing"
                  : "Choosing pictures that fit"
                : waiting}
          </p>
        </article>
      )}
      {readingError && <p role="alert">{readingError}</p>}
      {elsewhere && (
        <p role="status" className="muted">
          Still working on this chat. <button type="button" onClick={() => stopReply(chatId)}>Stop</button>
        </p>
      )}
    </div>
  );
}
