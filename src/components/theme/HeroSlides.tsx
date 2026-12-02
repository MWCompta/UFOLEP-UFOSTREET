import type { CSSProperties } from "react";

/** Durée d'affichage d'une photo et du fondu (voir les @keyframes hero-fade-N de globals.css). */
const SLIDE_SECONDS = 6;
const FADE_SECONDS = 1.5;

/** Photos du bandeau d'accueil en fondu enchaîné (CSS seul, figé si « réduire les animations »). */
export function HeroSlides({ urls }: { urls: string[] }) {
  if (urls.length === 0) return null;
  const n = urls.length;
  return (
    <div className="absolute inset-0 -z-10">
      {urls.map((url, i) => {
        const style =
          n > 1
            ? ({
                "--hero-cycle": `${n * SLIDE_SECONDS}s`,
                animationName: `hero-fade-${n}`,
                animationDelay: `${i * SLIDE_SECONDS - FADE_SECONDS}s`,
              } as CSSProperties)
            : undefined;
        return (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={url}
            src={url}
            alt={`Ambiance d'un tournoi UFO Street League (photo ${i + 1} sur ${n})`}
            className="hero-slide absolute inset-0 h-full w-full object-cover grayscale-[35%]"
            style={style}
            loading={i === 0 ? "eager" : "lazy"}
          />
        );
      })}
    </div>
  );
}
