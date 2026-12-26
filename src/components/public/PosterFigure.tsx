"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Affiche du haut de la page publique : penchée, cliquable (image en grand dans un nouvel onglet),
 * lien « Télécharger l'affiche (PDF) » si un PDF existe. Image introuvable (404) : retirée sans laisser
 * de trou ; le lien PDF reste s'il existe.
 */
export function PosterFigure({ posterUrl, posterPdfUrl, name }: { posterUrl: string | null; posterPdfUrl: string | null; name: string }) {
  const ref = useRef<HTMLImageElement>(null);
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    // Échec survenu avant l'hydratation : `onError` n'a pas été entendu.
    const img = ref.current;
    if (img?.complete && img.naturalWidth === 0) setBroken(true);
  }, []);
  const showImage = posterUrl !== null && !broken;
  if (!showImage && !posterPdfUrl) return null;
  return (
    <figure className="m-0 flex shrink-0 flex-col items-center gap-4 self-center">
      {showImage && (
        <a
          href={posterUrl}
          target="_blank"
          rel="noopener noreferrer"
          title="Voir l'affiche en grand (nouvel onglet)"
          className="block focus-visible:outline-4 focus-visible:outline-offset-8 focus-visible:outline-accent"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            ref={ref}
            src={posterUrl}
            alt={`Affiche du tournoi ${name}`}
            onError={() => setBroken(true)}
            className="h-[282px] w-[200px] rotate-3 border-4 border-white object-cover shadow-[10px_10px_0_var(--color-secondary)] sm:h-[423px] sm:w-[300px]"
          />
        </a>
      )}
      {posterPdfUrl && (
        <a
          href={posterPdfUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="flex min-h-11 items-center text-sm font-bold text-secondary underline underline-offset-4 focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          Télécharger l&apos;affiche (PDF)
        </a>
      )}
    </figure>
  );
}
