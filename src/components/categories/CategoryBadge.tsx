import { categoryBadgeClass } from "@/lib/tournaments/play-groups";

/**
 * Badge de la catégorie d'une équipe (groupe fusionné) ; couleur stable par rang de `sort_order`.
 * `size` : taille du texte (petite par défaut ; l'écran géant passe la sienne).
 */
export function CategoryBadge({
  label,
  colorIndex,
  size = "text-[0.7rem]",
}: {
  label: string;
  colorIndex: number;
  size?: string;
}) {
  return (
    <span
      className={`ml-1 inline-block rounded border px-1 ${size} leading-tight font-semibold whitespace-nowrap ${categoryBadgeClass(colorIndex)}`}
    >
      {label}
    </span>
  );
}
