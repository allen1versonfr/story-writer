export const count = (n: number) => `${n} ${n === 1 ? "photo" : "photos"}`;

export const isPicture = (file: File) => file.type.startsWith("image/");

/** Sends files to a character one at a time and sums up what happened in words. */
export async function uploadPhotos(characterId: number, files: File[], onProgress: (message: string) => void) {
  const pictures = files.filter(isPicture);
  const failed: string[] = [];
  let added = 0;
  let repeats = 0;
  for (const [i, file] of pictures.entries()) {
    onProgress(`Adding ${i + 1} of ${pictures.length}`);
    try {
      const query = new URLSearchParams({ characterId: String(characterId), name: file.name });
      const response = await fetch(`/api/photos?${query}`, { method: "POST", body: file });
      const result = await response.json();
      if (result.error) failed.push(`${file.name}: ${result.error}`);
      else if (result.added) added++;
      else repeats++;
    } catch {
      failed.push(`${file.name}: couldn't be sent to the app.`);
    }
  }
  const others = files.length - pictures.length;
  const summary = [
    `Added ${count(added)}.`,
    repeats > 0 && `${count(repeats)} already here.`,
    others > 0 && `Skipped ${others} ${others === 1 ? "file that isn't a picture" : "files that aren't pictures"}.`,
  ];
  return {
    added,
    note: summary.filter(Boolean).join(" "),
    error: failed.length ? `Couldn't add ${failed.slice(0, 5).join(" ")}${failed.length > 5 ? " And more." : ""}` : "",
  };
}
