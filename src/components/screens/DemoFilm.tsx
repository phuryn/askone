import { Film } from "@/components/kit/Film";
import { DEMO_FILM } from "@/lib/demo-film";

/** On the landing the introduction beside the player describes the film. */
export function DemoFilm({ compact = false }: { compact?: boolean }) {
  const { video, poster, captions, width, height, title, shortTitle, description, youtube } = DEMO_FILM;
  return <Film
    video={video}
    poster={poster}
    captions={captions}
    width={width}
    height={height}
    label={compact ? shortTitle : title}
    caption={
      <>
        {!compact && `${title}. ${description} `}Narrated, with English captions. Also on{" "}
        <a className="lander__detail-link" href={youtube} target="_blank" rel="noopener noreferrer">YouTube</a>.
      </>
    }
  />;
}
