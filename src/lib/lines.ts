const HEARTBEAT_MS = 10_000;

/** Streams JSON objects to the page, one per line, with an empty line now and then so phones don't give up waiting. The signal fires when the page goes away. */
export function lineStream<T>(work: (send: (event: T) => void, signal: AbortSignal) => Promise<void>): Response {
  const encoder = new TextEncoder();
  const gone = new AbortController();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: T) => {
        if (!gone.signal.aborted) controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      };
      const beat = setInterval(() => {
        if (!gone.signal.aborted) controller.enqueue(encoder.encode("\n"));
      }, HEARTBEAT_MS);
      await work(send, gone.signal).finally(() => clearInterval(beat));
      if (!gone.signal.aborted) controller.close();
    },
    cancel: () => gone.abort(),
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store, no-transform" },
  });
}
