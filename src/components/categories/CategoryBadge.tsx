import { categoryBadgeClass } from "@/lib/tournaments/play-groups";

/**
 * Badge de la catégorie d'une équipe (groupe fusionné) ; couleur stable par rang de `sort_order`.
 * `className` : classes ajoutées, taille du texte comprise (petite par défaut ; l'écran géant passe la sienne).
 */
export function CategoryBadge({
  label,
  colorIndex,
  className = "text-[0.7rem]",
}: {
  label: string;
  colorIndex: number;
  className?: string;
}) {
  return (
    <span
      className={`ml-1 inline-block rounded border px-1 ${className} leading-tight font-semibold whitespace-nowrap ${categoryBadgeClass(colorIndex)}`}
    >
      {label}
    </span>
  );
}
