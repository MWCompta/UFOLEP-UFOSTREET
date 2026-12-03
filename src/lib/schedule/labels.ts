import type { BreakKind, RuptureFormat } from "@/domain/schedule/types";

export const BREAK_KIND_LABELS: Record<BreakKind, string> = {
  rupture: "Rupture",
  story: "11 Story / défi",
  show: "Show",
  ceremony: "Cérémonie (inauguration…)",
  snack: "Goûter",
  pause: "Pause",
};

export const RUPTURE_FORMAT_LABELS: Record<RuptureFormat, string> = {
  together: "Toutes les équipes ensemble",
  duels: "Duels (deux par deux)",
  passages: "Passages l'une après l'autre",
  free: "Créneau libre (aucune rencontre préparée)",
};
