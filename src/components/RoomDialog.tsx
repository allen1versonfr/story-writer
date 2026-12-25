"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { answerRoom, emptyRoom, readRoom, watchRoom } from "./room";

/** Shown over any page when a model is about to load and memory is short. */
export function RoomDialog() {
  const { checking, warning } = useSyncExternalStore(watchRoom, readRoom, emptyRoom);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (warning) dialog.current?.showModal();
    else dialog.current?.close();
  }, [warning]);

  return (
    <>
      {checking && (
        <p className="room-check" role="status">
          Checking free memory
        </p>
      )}
      <dialog ref={dialog} className="room" aria-labelledby="room-title" onCancel={() => answerRoom(false)}>
        <h2 id="room-title">Your computer is low on memory</h2>
        <p>{warning}</p>
        <p className="muted">Closing other programs helps. If you go ahead, the app won&apos;t ask again for an hour.</p>
        <div className="row">
          <button type="button" onClick={() => answerRoom(false)}>
            Not now
          </button>
          <button type="button" onClick={() => answerRoom(true)}>
            Go ahead anyway
          </button>
        </div>
      </dialog>
    </>
  );
}
