"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Logo de structure du bandeau : retiré s'il ne se charge pas (fichier supprimé, 404),
 * pour ne laisser ni icône d'image cassée ni texte de remplacement au centre du bandeau.
 */
export function StructureImage({ src, alt, className }: { src: string; alt: string; className: string }) {
  const ref = useRef<HTMLImageElement>(null);
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    // Échec survenu avant l'hydratation : `onError` n'a pas été entendu.
    const img = ref.current;
    if (img?.complete && img.naturalWidth === 0) setBroken(true);
  }, []);
  if (broken) return null;
  // eslint-disable-next-line @next/next/no-img-element
  return <img ref={ref} src={src} alt={alt} className={className} onError={() => setBroken(true)} />;
}
