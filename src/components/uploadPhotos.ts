import { count, looksLikeVideo } from "@/lib/media";

/** Some systems don't know the type of video files, so the name counts too. */
export const isVideoFile = (file: File) => file.type.startsWith("video/") || looksLikeVideo(file.name);
export const isUsable = (file: File) => file.type.startsWith("image/") || isVideoFile(file);

/** Sends photos and videos to a character one at a time and sums up what happened in words. */
export async function uploadPhotos(characterId: number, files: File[], onProgress: (message: string) => void) {
  const usable = files.filter(isUsable);
  const failed: string[] = [];
  const added = { photos: 0, videos: 0 };
  let repeats = 0;
  for (const [i, file] of usable.entries()) {
    onProgress(`Adding ${i + 1} of ${usable.length}${isVideoFile(file) ? ". Videos take a little longer" : ""}`);
    try {
      const query = new URLSearchParams({ characterId: String(characterId), name: file.name });
      const response = await fetch(`/api/photos?${query}`, { method: "POST", body: file });
      const result = await response.json();
      if (result.error) failed.push(`${file.name}: ${result.error}`);
      else if (result.added) added[result.video ? "videos" : "photos"]++;
      else repeats++;
    } catch {
      failed.push(`${file.name}: couldn't be sent to the app.`);
    }
  }
  const others = files.length - usable.length;
  const summary = [
    added.photos + added.videos > 0 ? `Added ${count(added.photos, added.videos)}.` : "Nothing new to add.",
    repeats > 0 && `${repeats} already here.`,
    others > 0 && `Skipped ${others} other ${others === 1 ? "file" : "files"}.`,
  ];
  return {
    added: added.photos + added.videos,
    note: summary.filter(Boolean).join(" "),
    error: failed.length ? `Couldn't add ${failed.slice(0, 5).join(" ")}${failed.length > 5 ? " And more." : ""}` : "",
  };
}
