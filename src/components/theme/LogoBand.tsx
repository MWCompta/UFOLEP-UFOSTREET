import { BRAND, BRAND_ALT } from "@/lib/brand/assets";
import type { StructureLogo } from "@/lib/brand/tournament-brand";
import { StructureImage } from "./StructureImage";

export type { StructureLogo };

/** Logos : hauteur fixe, largeur bornée par la colonne (proportions gardées, jamais de débordement). */
const FIT = "w-auto max-w-full object-contain";

/**
 * Bandeau blanc des logos (V3) : UFOLEP national à gauche, UFOLEP 54 à droite, logo de la structure
 * au centre s'il existe. Tailles réduites d'environ 40 % sur téléphone ; `compact` pour l'écran géant
 * (hauteurs fixes en px, les deux logos UFOLEP à 40 px).
 * Masqué à l'impression.
 */
export function LogoBand({ structure = null, compact = false }: { structure?: StructureLogo | null; compact?: boolean }) {
  const h = compact
    ? // Écran géant : hauteurs en px, hors de la mise à l'échelle `.screen-fit` (logos UFOLEP identiques, lisibles de loin).
      { ufolep: "h-[40px]", ufolep54: "h-[40px]", structure: "h-[56px]" }
    : { ufolep: "h-6 md:h-10", ufolep54: "h-[30px] md:h-[50px]", structure: "h-11 md:h-[74px]" };
  return (
    <div
      data-testid="logo-band"
      className={`grid grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_minmax(0,1fr)] items-center gap-2 bg-white px-2 sm:px-6 md:px-10 print:hidden ${
        compact ? "min-h-[48px] py-[4px]" : "min-h-14 py-2 md:min-h-24"
      }`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={BRAND.ufolep.color} alt={BRAND_ALT.ufolep} className={`${h.ufolep} ${FIT} justify-self-start`} />
      {structure && (
        <StructureImage
          src={structure.url}
          alt={structure.alt}
          className={`${h.structure} ${FIT} col-start-2 justify-self-center`}
        />
      )}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={BRAND.ufolep54.color}
        alt={BRAND_ALT.ufolep54}
        className={`${h.ufolep54} ${FIT} col-start-3 justify-self-end`}
      />
    </div>
  );
}
