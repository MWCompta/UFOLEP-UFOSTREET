import type { BreakKind, RuptureFormat } from "@/domain/schedule/types";

export const BREAK_KIND_LABELS: Record<BreakKind, string> = {
  rupture: "Rupture",
  story: "11 Story / défi",
  show: "Show",
  ceremony: "Cérémonie (inauguration…)",
  snack: "Goûter",
  pause: "Pause",
  finals: "Phase finale",
};

export const RUPTURE_FORMAT_LABELS: Record<RuptureFormat, string> = {
  together: "Toutes les équipes ensemble",
  duels: "Duels (deux par deux)",
  passages: "Passages l'une après l'autre",
  free: "Créneau libre (aucune rencontre préparée)",
};

const normalized = (text: string) => text.trim().toLocaleLowerCase("fr");

/**
 * Titre d'une entrée du déroulé : « Goûter : Goûter des jeunes », le libellé
 * seul d'un tour, et le type seul quand le libellé le répète (« Goûter »,
 * libellé par défaut sans la précision entre parenthèses) ou est vide.
 */
export function timelineEntryTitle(kind: string, label: string): string {
  if (kind === "round") return label;
  const kindLabel = BREAK_KIND_LABELS[kind as BreakKind] ?? "Bloc";
  const text = normalized(label);
  if (text === "" || text === normalized(kindLabel) || text === normalized(kindLabel.replace(/ \(.*\)$/, "")))
    return kindLabel;
  return `${kindLabel} : ${label}`;
}
