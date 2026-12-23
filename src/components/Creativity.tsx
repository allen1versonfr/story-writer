"use client";

import { useState } from "react";
import { levelOf, MOST } from "@/lib/creativity";

export function Creativity({ saved }: { saved: number }) {
  const [level, setLevel] = useState(saved);
  const { name, about } = levelOf(level);
  return (
    <label>
      Creativity
      <input
        type="range"
        name="creativity"
        min={1}
        max={MOST}
        step={1}
        value={level}
        aria-valuetext={name}
        onChange={(e) => setLevel(Number(e.target.value))}
      />
      <small>
        {name}. {about}
      </small>
    </label>
  );
}
