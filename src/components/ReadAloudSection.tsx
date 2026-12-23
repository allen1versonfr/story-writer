"use client";

import { readAloud, setReading, stopReading, useReadAloud } from "./readAloud";

const RATES = [0.75, 0.9, 1, 1.15, 1.3, 1.5, 2];
const SAMPLE = "The lamp was still lit when she came back. Nobody had been waiting for her.";

export function ReadAloudSection() {
  const { partId, error, reading, voices, ready } = useReadAloud();
  return (
    <section className="model">
      <h2>Read aloud</h2>
      <p className="muted">
        Reads replies with the voices built into this device, so it is free and the story isn&apos;t sent anywhere. These settings
        are for this device only.
      </p>
      {!ready ? (
        <p role="status">Looking for voices</p>
      ) : voices.length === 0 ? (
        <p role="alert">No built-in voices found. You can add one in this device&apos;s speech settings.</p>
      ) : (
        <>
          <div className="pair">
            <label>
              Voice
              <select value={voices.some((v) => v.voiceURI === reading.voice) ? reading.voice : ""} onChange={(e) => setReading({ voice: e.target.value })}>
                <option value="">This device&apos;s usual voice</option>
                {voices.map((voice) => (
                  <option key={voice.voiceURI} value={voice.voiceURI}>
                    {voice.name} ({voice.lang})
                  </option>
                ))}
              </select>
            </label>
            <label>
              Speed
              <select value={reading.rate} onChange={(e) => setReading({ rate: Number(e.target.value) })}>
                {RATES.map((rate) => (
                  <option key={rate} value={rate}>
                    {rate === 1 ? "Normal" : `${rate} times`}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="check">
            <input type="checkbox" checked={reading.auto} onChange={(e) => setReading({ auto: e.target.checked })} />
            Start reading each new reply by itself
          </label>
          <div className="row">
            <button type="button" onClick={() => (partId === 0 ? stopReading() : readAloud(0, SAMPLE))}>
              {partId === 0 ? "Stop" : "Hear a sample"}
            </button>
          </div>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
