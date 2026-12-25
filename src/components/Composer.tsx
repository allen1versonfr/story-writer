"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { dollars, estimate, estimateExtras } from "@/lib/cost";
import { IDEA_WORDS } from "@/lib/ideas";
import { shortName, thinkingRoom } from "@/lib/models";
import { buildPrompt, promptText, TOO_LONG } from "@/lib/prompt";
import type { Character, Fact, MasterPrompt, Part, PublicModel, Style } from "@/lib/types";
import { Ideas } from "./Ideas";
import { allowReading } from "./readAloud";
import { hasRoom } from "./room";
import { startReply, stopReply, useReplies } from "./liveReplies";
import { useAwake } from "./useAwake";
import { useModelStatus } from "./useModelStatus";

const LENGTHS = [200, 500, 1000, 2000, 3000, 4000, 5000];

/** On a phone the keyboard would cover the chat, and its Enter key is the only way to start a new line. */
const isTouch = () => window.matchMedia("(pointer: coarse)").matches;

type Props = {
  /** Missing until a new chat's first message is sent. */
  chatId?: number;
  settings: PublicModel;
  masterPrompt: MasterPrompt | null;
  characters: Character[];
  parts: Part[];
  /** The story notes, once a chat has some. */
  memory?: { text: string; upto: number };
  /** What the writer is told about the reader, from tasteText. */
  taste: string;
  facts: Fact[];
  style: Style | null;
  savedMessage: string;
  savedWords: number;
  spent: number;
  busy: boolean;
  /** Makes the chat and returns its id, or null if that failed. */
  create?: (message: string) => Promise<number | null>;
};

export function Composer(props: Props) {
  const { chatId, settings, masterPrompt, characters, parts, memory, taste, facts, style, savedMessage, savedWords, spent, busy, create } = props;
  const router = useRouter();
  const live = useReplies().get(chatId ?? 0);
  const [typed, setTyped] = useState<string | null>(null);
  const [words, setWords] = useState(savedWords);
  const [creating, setCreating] = useState(false);
  const [asking, setAsking] = useState(false);
  const [checking, setChecking] = useState(false);
  const { status } = useModelStatus("writing");
  const awake = useAwake();
  const box = useRef<HTMLTextAreaElement>(null);

  const writing = live?.status === "writing";
  // A message that failed goes back in the box, unless it was a second try at one that is still in the chat.
  const unsent = live ? (live.status === "failed" && live.replaces === undefined ? live.message : "") : busy ? "" : savedMessage;
  const message = typed ?? unsent;
  const prompt = buildPrompt({ masterPrompt, characters, taste, style, facts, memory, parts, instruction: message, words, context: settings.context });
  const price = estimate(settings, promptText(prompt), words);
  const extras = estimateExtras(settings, words);
  const model = shortName(status?.active ?? settings.model);
  const online = settings.service === "online";
  // While the model is still being checked, sending is fine: the server checks it again.
  const ready = awake && (!status || status.active !== null) && !prompt.tooLong && !writing && !busy && !creating && !asking && !checking;

  useEffect(() => {
    if (!isTouch()) box.current?.focus();
  }, []);

  // Coming back from another tab: pick up characters, rules and prices edited there.
  useEffect(() => {
    const refresh = () => document.visibilityState === "visible" && router.refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, [router]);

  async function send() {
    if (!ready) return;
    allowReading();
    setChecking(true);
    const go = await hasRoom("writing");
    setChecking(false);
    if (!go) return;
    let id = chatId ?? null;
    if (id === null && create) {
      setCreating(true);
      id = await create(message);
      setCreating(false);
    }
    if (id === null) return;
    startReply(id, message, words);
    setTyped(null);
    if (chatId === undefined) {
      router.push(`/stories/${id}`);
      router.refresh();
    }
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || isTouch()) return;
    event.preventDefault();
    void send();
  }

  const cast = characters.length === 0 ? "no characters" : characters.map((c) => c.name).join(", ");
  return (
    <form
      className={writing && !message ? "composer waiting" : "composer"}
      aria-label="Message"
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      {live?.note && !writing && <p role="status">{live.note}</p>}
      {live?.error && <p role="alert">{live.error}</p>}
      {prompt.tooLong && <p role="alert">{TOO_LONG}</p>}
      {status && !status.active && (
        <p role="alert">
          {status.problem} <Link href="/settings">Open Settings</Link>
        </p>
      )}
      {chatId !== undefined && parts.length > 0 && !writing && (!busy || asking) && (
        <Ideas
          // Old ideas don't fit a story that has moved on.
          key={`${parts.at(-1)!.id} ${parts.at(-1)!.text.length}`}
          chatId={chatId}
          price={online ? estimate(settings, promptText(prompt), IDEA_WORDS).likely : 0}
          disabled={!awake || status?.active === null}
          onAsking={setAsking}
          onPick={(idea) => {
            setTyped(idea);
            if (!isTouch()) box.current?.focus();
          }}
        />
      )}
      <textarea
        aria-label="Your message"
        ref={box}
        placeholder={parts.length ? "What happens next?" : "How does it start?"}
        rows={3}
        readOnly={!awake || checking}
        value={message}
        onChange={(e) => setTyped(e.target.value)}
        onKeyDown={onKeyDown}
      />
      <div className="row">
        <select aria-label="Reply length" value={words} onChange={(e) => setWords(Number(e.target.value))}>
          {LENGTHS.map((n) => (
            <option key={n} value={n}>
              About {n.toLocaleString("en-US")} words
            </option>
          ))}
        </select>
        <p className={online ? "price" : "price free"}>
          {online ? `About ${dollars(price.likely + extras)}, up to ${dollars(price.most + extras)}` : "Free"}, {model}
        </p>
        {writing && chatId !== undefined ? (
          <button type="button" onClick={() => stopReply(chatId)}>
            Stop
          </button>
        ) : (
          <button type="submit" className="primary" disabled={!ready}>
            {message.trim() || parts.length === 0 ? "Send" : "Carry on"}
          </button>
        )}
      </div>
      <details>
        <summary>What gets sent</summary>
        <div className="sent">
          <p>
            {masterPrompt ? `The master prompt "${masterPrompt.title}"` : "No master prompt"}, {taste && "your rules, "}{style && `the style "${style.name}", `}{prompt.notesUsed && "the story notes, "}
            {prompt.factNames.length > 0 && `what you wrote about ${prompt.factNames.join(", ")}, `}{cast}
            {prompt.wordsTotal > 0 &&
              (prompt.wordsSent === prompt.wordsTotal
                ? ", and the whole chat so far"
                : `, and the last ${prompt.wordsSent.toLocaleString("en-US")} of the chat's ${prompt.wordsTotal.toLocaleString("en-US")} words`)}
            . {spent > 0 && `This chat has cost ${dollars(spent)}.`}
          </p>
          {thinkingRoom(settings) > 0 && (
            <p>{model} may think before writing. Thinking is billed too, and only the &quot;up to&quot; price allows for it.</p>
          )}
          <textarea aria-label="Full prompt" readOnly rows={10} value={promptText(prompt)} />
        </div>
      </details>
      {prompt.forgets && !prompt.tooLong && (
        <p className="muted">The start of this chat no longer fits in the model&apos;s memory, so mention anything from it that matters.</p>
      )}
    </form>
  );
}
