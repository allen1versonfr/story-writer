"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { dollars } from "@/lib/cost";
import { estimateLearning } from "@/lib/style-cost";
import { countWords, FEWEST_WORDS } from "@/lib/style";
import type { PublicModel, Style, StyleState } from "@/lib/types";
import { hasRoom } from "./room";

const LOST = "Couldn't reach the app. Check that it's still running, then try again.";

/** Takes in stories and has the app learn from them in the background. With a style, it adds to that one. */
export function StyleLessons({ style, settings }: { style?: Pick<Style, "id" | "name">; settings: PublicModel }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [stories, setStories] = useState("");
  const [state, setState] = useState<StyleState | null>(null);
  const [error, setError] = useState("");
  /** True from pressing the button until the result has been shown. */
  const [mine, setMine] = useState(false);
  const running = state?.running ?? false;
  const words = countWords(stories);

  useEffect(() => {
    let gone = false;
    const check = () =>
      fetch("/api/styles").then(
        async (response) => {
          const next: StyleState = await response.json();
          if (gone) return;
          setState(next);
          if (next.running || !mine) return;
          setMine(false);
          if (next.error) return setError(next.error);
          setStories("");
          if (!style && next.styleId) router.push(`/styles/${next.styleId}`);
          router.refresh();
        },
        () => {},
      );
    void check();
    const timer = setInterval(check, running || mine ? 1500 : 15_000);
    return () => {
      gone = true;
      clearInterval(timer);
    };
  }, [running, mine, style, router]);

  async function send(body: object) {
    if ("stories" in body && !(await hasRoom("writing"))) return;
    const response = await fetch("/api/styles", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    if (!response?.ok) return setError(LOST);
    const next: StyleState = await response.json();
    setState(next);
    if (next.error && !next.running) setError(next.error);
    else if ("stories" in body) {
      if (next.error) setError(next.error);
      else setMine(true);
    }
  }

  async function load(event: React.ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const files = [...(input.files ?? [])];
    const texts: string[] = [];
    const refused: string[] = [];
    for (const file of files) {
      try {
        // fatal: a Word file or PDF should be refused, not turned into garbled text.
        texts.push(new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()));
      } catch {
        refused.push(file.name);
      }
    }
    setStories((before) => [before.trim(), ...texts].filter(Boolean).join("\n\n"));
    setError(refused.length > 0 ? `Not plain text: ${refused.join(", ")}. Save it as .txt or .md, or paste the text instead.` : "");
    if (!name && texts.length > 0) setName(files[0].name.replace(/\.[^.]+$/, ""));
    input.value = "";
  }

  return (
    <form
      className="editor"
      onSubmit={(event) => {
        event.preventDefault();
        setError("");
        void send({ name, stories, styleId: style?.id });
      }}
    >
      {!style && (
        <label>
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={200} placeholder="Grok thriller" autoComplete="off" />
        </label>
      )}
      <label>
        Stories
        <small>Paste one or more. A few thousand words teach it more than a single scene.</small>
        <textarea rows={10} required value={stories} onChange={(e) => setStories(e.target.value)} />
      </label>
      <label>
        Add text files
        <input type="file" multiple accept=".txt,.md,text/plain,text/markdown" onChange={load} />
      </label>
      {running ? (
        <div className="status">
          <p role="status">{state!.text}. You can leave this page, it goes on by itself.</p>
          <button type="button" onClick={() => send({ stop: true })}>
            Stop
          </button>
        </div>
      ) : (
        <div className="row">
          <button className="primary" disabled={mine || words < FEWEST_WORDS}>
            {style ? "Learn from these too" : "Learn this style"}
          </button>
          <p className="muted">
            {words === 0
              ? `Needs at least ${FEWEST_WORDS} words.`
              : `${words.toLocaleString("en-US")} words${words < FEWEST_WORDS ? `, needs at least ${FEWEST_WORDS}` : ""}. ${
                  settings.service === "online" ? `About ${dollars(estimateLearning(settings, stories))}, and it sends them to ${new URL(settings.baseUrl).host}.` : "Free."
                }`}
          </p>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
