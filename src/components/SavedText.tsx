"use client";

import { useState } from "react";

type Props = Omit<React.ComponentProps<"textarea">, "value" | "defaultValue" | "onChange"> & { saved: string };

/** A text box for something the app also changes by itself: it takes over the new text, so an old one is never saved over it. */
export function SavedText({ saved, ...rest }: Props) {
  const [text, setText] = useState(saved);
  const [lastSaved, setLastSaved] = useState(saved);
  if (saved !== lastSaved) {
    setLastSaved(saved);
    setText(saved);
  }
  return <textarea {...rest} value={text} onChange={(event) => setText(event.target.value)} />;
}
