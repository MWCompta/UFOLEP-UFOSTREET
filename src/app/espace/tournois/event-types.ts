import type { EventType } from "@/domain/tournament/settings";

export const EVENT_TYPE_OPTIONS: readonly (readonly [EventType, string])[] = [
  ["rdv", "Rendez-vous UFOSTREET"],
  ["final_departmental", "Finale départementale"],
  ["final_regional", "Finale régionale"],
  ["other", "Autre"],
];
