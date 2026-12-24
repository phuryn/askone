import type { ReactNode } from "react";

/** A self-hosted film on a public page: the browser's own player, framed like
 *  a `Shot`, with captions. `preload="none"` downloads nothing but the poster
 *  until the visitor presses play. */
export function Film({ video, poster, captions, width, height, label, caption }: {
  video: string;
  poster: string;
  captions: string;
  width: number;
  height: number;
  label: string;
  caption: ReactNode;
}) {
  return <figure className="film">
    <video className="film__video" controls playsInline preload="none" poster={poster} width={width} height={height} aria-label={label}>
      <source src={video} type="video/mp4" />
      <track kind="captions" src={captions} srcLang="en" label="English" />
    </video>
    <figcaption className="film__caption">{caption}</figcaption>
  </figure>;
}
