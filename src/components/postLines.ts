/** Posts to the app and hands over each JSON line as it arrives. Throws if the stream breaks off. */
export async function postLines<T extends object>(
  url: string,
  body: unknown,
  onEvent: (event: T) => void,
  signal?: AbortSignal,
  /** Called whenever anything arrives, even the empty lines that only show the app is still there. */
  onBytes?: () => void,
) {
  const response = await fetch(url, {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok || !response.body) throw new Error();
  let buffer = "";
  let ended = false;
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
    buffer += chunk.value;
    const lines = buffer.split("\n");
    buffer = lines.pop()!;
    onBytes?.();
    for (const line of lines) {
      if (!line) continue;
      const event = JSON.parse(line) as T;
      if ("done" in event || "error" in event) ended = true;
      onEvent(event);
    }
  }
  if (!ended) throw new Error();
}
