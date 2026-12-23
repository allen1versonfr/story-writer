/** Videos share the photo library. They are always kept as MP4, so the file's name tells them apart. */
export const isVideo = (file: string) => file.endsWith(".mp4");

const VIDEO_NAME = /\.(mp4|mov|m4v|webm|mkv|avi|3gp)$/i;
export const looksLikeVideo = (name: string) => VIDEO_NAME.test(name);

export const LARGEST_PHOTO = 40 * 1024 * 1024;
export const LARGEST_VIDEO = 400 * 1024 * 1024;
/** Longer videos are cut to their start. */
export const VIDEO_SECONDS = 60;
/** How many moments of a video the vision model sees. */
export const MOMENTS = 4;

const some = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** Such as "3 photos and 1 video". */
export const count = (photos: number, videos = 0) =>
  [(photos > 0 || videos === 0) && some(photos, "photo"), videos > 0 && some(videos, "video")].filter(Boolean).join(" and ");

export function countOf(items: { file: string }[]) {
  const videos = items.filter((item) => isVideo(item.file)).length;
  return count(items.length - videos, videos);
}
