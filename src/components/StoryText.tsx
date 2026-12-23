import { Fragment } from "react";
import { paragraphs } from "@/lib/paragraphs";
import type { Picture } from "@/lib/types";
import { type StoryPhoto, StoryPicture } from "./StoryPicture";

type Props = { text: string; pictures: Picture[]; photos: StoryPhoto[]; partId?: number };

/** A reply with its photos set beside the right paragraphs. Without a part id it is still being written. */
export function StoryText({ text, pictures, photos, partId }: Props) {
  const lines = paragraphs(text);
  const show = (some: Picture[]) =>
    some.map((picture) => <StoryPicture key={picture.photoId} partId={partId} picture={picture} photos={photos} />);
  return (
    <div className={partId === undefined ? "prose draft" : "prose"}>
      {lines.map((line, i) => (
        <Fragment key={i}>
          {show(pictures.filter((picture) => picture.paragraph === i))}
          <p>{line}</p>
        </Fragment>
      ))}
      {show(pictures.filter((picture) => picture.paragraph >= lines.length))}
    </div>
  );
}
