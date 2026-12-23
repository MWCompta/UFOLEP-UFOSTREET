import { categoryBadgeClass } from "@/lib/tournaments/play-groups";

/** Badge de la catégorie d'une équipe (groupe fusionné) ; couleur stable par rang de `sort_order`. */
export function CategoryBadge({ label, colorIndex }: { label: string; colorIndex: number }) {
  return (
    <span
      className={`ml-1 inline-block rounded border px-1 text-[0.7rem] leading-tight font-semibold whitespace-nowrap ${categoryBadgeClass(colorIndex)}`}
    >
      {label}
    </span>
  );
}
