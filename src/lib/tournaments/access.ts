import "server-only";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { DEFAULT_FINALS, finalsConfigSchema, type FinalsConfig } from "@/domain/tournament/finals";
import {
  defaultSettings,
  tournamentSettingsSchema,
  type EventType,
  type TournamentSettings,
} from "@/domain/tournament/settings";
import type { TournamentStatus } from "@/domain/tournament/status";
import { getSessionUser } from "@/lib/auth/session";
import type { SessionUser } from "@/lib/auth/session-model";
import { createServerSupabase } from "@/lib/supabase/server";

export type TournamentRow = {
  id: string;
  committee_id: string;
  program_id: string;
  season_id: string;
  slug: string;
  name: string;
  event_type: EventType;
  starts_on: string;
  ends_on: string;
  location: string;
  description: string;
  status: TournamentStatus;
  settings: TournamentSettings;
  finals: FinalsConfig;
  /** false quand le JSON stocké est invalide (les défauts sont alors utilisés). */
  settingsValid: boolean;
  finalsValid: boolean;
  /** Chemins d'objets du bucket « tournament-assets » (null : absent). */
  structureLogoPath: string | null;
  structureName: string | null;
  posterImagePath: string | null;
  posterPdfPath: string | null;
};

type VisualFields = "structureLogoPath" | "structureName" | "posterImagePath" | "posterPdfPath";

export const TOURNAMENT_COLUMNS =
  "id, committee_id, program_id, season_id, slug, name, event_type, starts_on, ends_on, location, description, status, settings, finals, structure_logo_path, structure_name, poster_image_path, poster_pdf_path";

const textOrNull = (value: unknown): string | null => (typeof value === "string" ? value : null);

/** Convertit une ligne brute en TournamentRow (repli sur les défauts si settings/finals invalides). */
export function toTournamentRow(raw: Record<string, unknown>): TournamentRow {
  const eventType = raw.event_type as EventType;
  const settings = tournamentSettingsSchema.safeParse(raw.settings);
  // Repli : qualifiant sauf « non » explicitement enregistré (on ne promeut pas un « non » en « oui »).
  const storedQualifier = (raw.settings as { nationalQualifier?: unknown } | null | undefined)?.nationalQualifier;
  const finals = finalsConfigSchema.safeParse(raw.finals);
  const {
    structure_logo_path: structureLogoPath,
    structure_name: structureName,
    poster_image_path: posterImagePath,
    poster_pdf_path: posterPdfPath,
    ...rest
  } = raw;
  return {
    ...(rest as Omit<TournamentRow, "settings" | "finals" | "settingsValid" | "finalsValid" | VisualFields>),
    settings: settings.success
      ? settings.data
      : { ...defaultSettings(eventType), nationalQualifier: storedQualifier !== false },
    finals: finals.success ? finals.data : DEFAULT_FINALS,
    settingsValid: settings.success,
    finalsValid: finals.success,
    structureLogoPath: textOrNull(structureLogoPath),
    structureName: textOrNull(structureName),
    posterImagePath: textOrNull(posterImagePath),
    posterPdfPath: textOrNull(posterPdfPath),
  };
}

/** Comités où l'utilisateur peut créer des tournois (null = tous : architecte). */
export function managedCommitteeIds(user: SessionUser): string[] {
  return user.roles
    .filter((r) => r.role === "tournament_manager" && r.committeeId !== null)
    .map((r) => r.committeeId as string);
}

/**
 * Exige un chargé de tournoi (ou l'architecte) pour ce tournoi. Connexion requise ;
 * tournoi inconnu ou non gérable => 404 (la base fait foi : can_manage_tournament + RLS).
 */
export async function requireTournamentManager(
  tournamentId: string,
): Promise<{ user: SessionUser; tournament: TournamentRow }> {
  const user = await getSessionUser();
  if (!user) redirect("/connexion");
  if (!z.string().uuid().safeParse(tournamentId).success) notFound();

  const supabase = await createServerSupabase();
  const { data: allowed } = await supabase.rpc("can_manage_tournament", { p_tournament_id: tournamentId });
  if (allowed !== true) notFound();

  const { data } = await supabase.from("tournaments").select(TOURNAMENT_COLUMNS).eq("id", tournamentId).maybeSingle();
  if (!data) notFound();
  return { user, tournament: toTournamentRow(data as Record<string, unknown>) };
}
