import { tournamentSettingsSchema, type TournamentSettings } from "@/domain/tournament/settings";

export type MergeResult =
  | { ok: true; settings: TournamentSettings }
  | { ok: false; code: "STORED_SETTINGS_INVALID" | "INVALID_SETTINGS" };

/**
 * Fusionne la modification d'un onglet dans les réglages enregistrés. Si le JSON stocké est
 * invalide (les défauts auraient été substitués), on refuse plutôt que d'écraser en silence
 * les données de l'autre onglet.
 */
export function mergeSettings(
  stored: { settings: TournamentSettings; settingsValid: boolean },
  patch: Partial<TournamentSettings>,
): MergeResult {
  if (!stored.settingsValid) return { ok: false, code: "STORED_SETTINGS_INVALID" };
  const parsed = tournamentSettingsSchema.safeParse({ ...stored.settings, ...patch });
  return parsed.success ? { ok: true, settings: parsed.data } : { ok: false, code: "INVALID_SETTINGS" };
}
