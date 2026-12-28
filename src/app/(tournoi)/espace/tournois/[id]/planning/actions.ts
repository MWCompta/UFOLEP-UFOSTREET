"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { SNAPSHOT_KEYS, type PublishedSnapshot } from "@/domain/schedule/snapshot";
import { scoringRuleSummary } from "@/domain/scoring/rules";
import { canTransition } from "@/domain/tournament/status";
import type { ScheduleDraft } from "@/domain/schedule/types";
import { rpcErrorCode } from "@/lib/access-requests/errors";
import { appBaseUrl } from "@/lib/app-url";
import { getSessionUser } from "@/lib/auth/session";
import { createServerSupabase } from "@/lib/supabase/server";
import { requireTournamentManager } from "@/lib/tournaments/access";
import { tournamentErrorMessage } from "@/lib/tournaments/errors";
import { publicPeriod } from "@/lib/tournaments/upcoming";
import { visualPublicUrl } from "@/lib/visuals/paths";

export type ActionFailure = { ok: false; code: string; message: string };
export type ScheduleActionResult = { ok: true; revision: number } | ActionFailure;
export type PublishActionResult = { ok: true; version: number } | ActionFailure;

const uuid = z.string().uuid();
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const isoOffset = z.string().datetime({ offset: true });
const formats = z.enum(["together", "duels", "passages", "free"]);

/** Forme de la charge utile ; save_schedule revérifie toutes les règles métier. */
const draftSchema = z.object({
  settings: z.object({
    scenario: z.enum(["single_day", "split_two_days", "rotation_then_finals", "category_per_day", "full_each_day"]),
    oddTeamMode: z.enum(["bye", "trio"]),
    seed: z
      .number()
      .int()
      .min(0)
      .max(2 ** 31 - 1),
  }),
  roundMinutes: z.number().int().min(1).max(240),
  days: z
    .array(
      z.object({
        dayIndex: z.number().int().min(1).max(31),
        date,
        startTime: time,
        targetEndTime: time.nullable(),
        roundCount: z.number().int().min(0).max(100),
        categoryIds: z.array(uuid).min(1).nullable(),
      }),
    )
    .min(1)
    .max(31),
  breaks: z
    .array(
      z.object({
        dayIndex: z.number().int().min(1).max(31),
        afterRound: z.number().int().min(0),
        kind: z.enum(["rupture", "story", "show", "ceremony", "snack", "pause", "finals"]),
        label: z.string().max(120),
        minutes: z.number().int().min(0).max(480),
        workshopId: uuid.optional(),
        ruptureFormat: formats.optional(),
        sortOrder: z.number().int(),
      }),
    )
    .max(300),
  matches: z
    .array(
      z.object({
        phase: z.enum(["rotation", "rupture"]),
        round: z.number().int().min(1).optional(),
        breakIndex: z.number().int().min(0).optional(),
        workshopId: uuid,
        groupId: uuid,
        teams: z
          .array(z.object({ teamId: uuid, position: z.number().int().min(1), plannedAt: isoOffset.optional() }))
          .min(1)
          .max(64),
      }),
    )
    .max(3000),
});

const snapshotSchema = z.partialRecord(z.enum(SNAPSHOT_KEYS), z.unknown());

function failure(code: string): ActionFailure {
  return { ok: false, code, message: tournamentErrorMessage(code) };
}

function rpcFailure(error: { code?: string; message?: string }): ActionFailure {
  return failure(rpcErrorCode(error) || (error.code === "42501" ? "FORBIDDEN" : "inconnue"));
}

/**
 * Session expirée : un échec lisible plutôt que la redirection de
 * requireTournamentManager, qui ferait perdre la saisie de l'onglet.
 */
async function sessionExpired(): Promise<ActionFailure | null> {
  return (await getSessionUser()) ? null : failure("SESSION_EXPIRED");
}

function revalidate(tournamentId: string) {
  revalidatePath(`/espace/tournois/${tournamentId}`, "layout");
}

/** Enregistre le planning (remplacement complet) ; renvoie la nouvelle révision. */
export async function saveSchedule(
  tournamentId: string,
  expectedRevision: number,
  draft: ScheduleDraft,
): Promise<ScheduleActionResult> {
  const expired = await sessionExpired();
  if (expired) return expired;
  const { tournament } = await requireTournamentManager(tournamentId);
  const parsed = draftSchema.safeParse(draft);
  if (!parsed.success || !Number.isInteger(expectedRevision)) return failure("SCHEDULE_INVALID");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc("save_schedule", {
    p_tournament_id: tournament.id,
    p_expected_revision: expectedRevision,
    p_schedule: parsed.data,
  });
  if (error) return rpcFailure(error);
  revalidate(tournament.id);
  return { ok: true, revision: data as number };
}

/**
 * Recalcul de la suite du planning : remplace les rencontres des tours
 * ≥ `fromRound` et des blocs de rupture non figés (`draft.matches` ne
 * contient que celles-là). Pendant le tournoi, `snapshot` est publié dans la
 * même transaction ; avant (null), le planning repasse en brouillon.
 * save_schedule_rest revérifie le premier tour (SCHEDULE_ROUND_STARTED) et
 * toutes les règles métier.
 */
export async function saveScheduleRest(
  tournamentId: string,
  expectedRevision: number,
  fromRound: number,
  draft: ScheduleDraft,
  snapshot: PublishedSnapshot | null,
): Promise<ScheduleActionResult> {
  const expired = await sessionExpired();
  if (expired) return expired;
  if (!Number.isInteger(fromRound) || fromRound < 1 || !Number.isInteger(expectedRevision))
    return failure("SCHEDULE_INVALID");
  const { tournament } = await requireTournamentManager(tournamentId);
  const parsed = draftSchema.safeParse(draft);
  const parsedSnapshot = snapshot === null ? null : snapshotSchema.safeParse(snapshot);
  if (!parsed.success || (parsedSnapshot && !parsedSnapshot.success)) return failure("SCHEDULE_INVALID");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc("save_schedule_rest", {
    p_tournament_id: tournament.id,
    p_expected_revision: expectedRevision,
    p_from_round: fromRound,
    p_schedule: parsed.data,
    p_snapshot: parsedSnapshot ? parsedSnapshot.data : null,
  });
  if (error) return rpcFailure(error);
  revalidate(tournament.id);
  return { ok: true, revision: data as number };
}

/** Publie l'instantané de la révision enregistrée ; renvoie le numéro de version publiée. */
export async function publishSchedule(
  tournamentId: string,
  expectedRevision: number,
  snapshot: Record<string, unknown>,
): Promise<PublishActionResult> {
  const expired = await sessionExpired();
  if (expired) return expired;
  const { tournament } = await requireTournamentManager(tournamentId);
  const parsed = snapshotSchema.safeParse(snapshot);
  if (!parsed.success || !Number.isInteger(expectedRevision)) return failure("SCHEDULE_INVALID");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc("publish_schedule", {
    p_tournament_id: tournament.id,
    p_expected_revision: expectedRevision,
    p_snapshot: parsed.data,
  });
  if (error) return rpcFailure(error);
  revalidate(tournament.id);
  return { ok: true, version: data as number };
}

export async function unpublishSchedule(tournamentId: string): Promise<{ ok: true } | ActionFailure> {
  const expired = await sessionExpired();
  if (expired) return expired;
  const { tournament } = await requireTournamentManager(tournamentId);
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc("unpublish_schedule", { p_tournament_id: tournament.id });
  if (error) return rpcFailure(error);
  revalidate(tournament.id);
  return { ok: true };
}

/**
 * « Démarrer le tournoi » : passe le tournoi en `in_progress` (ouvre la saisie des
 * résultats), seulement quand le planning publié est à jour.
 */
export async function startTournament(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const expired = await sessionExpired();
  if (expired) redirect(`/espace/tournois/${encodeURIComponent(id)}/planning?erreur=${expired.code}`);
  const { tournament } = await requireTournamentManager(id);
  const back = `/espace/tournois/${tournament.id}/planning`;
  if (!canTransition(tournament.status, "in_progress")) redirect(`${back}?erreur=INVALID_STATUS_TRANSITION`);
  const supabase = await createServerSupabase();
  const { data: schedule } = await supabase
    .from("schedules")
    .select("status")
    .eq("tournament_id", tournament.id)
    .not("published_snapshot", "is", null)
    .maybeSingle();
  if (schedule?.status !== "published") redirect(`${back}?erreur=SCHEDULE_NOT_PUBLISHED`);
  const { data, error } = await supabase
    .from("tournaments")
    .update({ status: "in_progress" })
    .eq("id", tournament.id)
    .select("id");
  if (error) redirect(`${back}?erreur=${encodeURIComponent(rpcFailure(error).code)}`);
  if (!data || data.length === 0) redirect(`${back}?erreur=FORBIDDEN`);
  revalidatePath(`/espace/tournois/${tournament.id}`, "layout");
  redirect(`${back}?ok=demarre`);
}

export type DocumentsData = {
  ok: true;
  /** Base absolue des URL publiques (QR) ; null sans APP_URL en production. */
  appUrl: string | null;
  location: string;
  dates: string;
  /** Logo de la structure (en-tête des PDF) ; null sans logo. */
  structureLogoUrl: string | null;
  /** Réservés au chargé : fiches d'atelier imprimées, jamais publiques. */
  educators: Record<string, string>;
  ruleSummary: Record<string, string>;
  /** Version publiée brute (staff_schedule), contrôlée dans le navigateur ; null si rien n'est publié. */
  published: unknown;
};

/**
 * Données des PDF de l'onglet Planning (chargé seulement) : en-tête du
 * tournoi, éducateur·rices et barème de chaque atelier, version publiée.
 * Limite de calcul : seul le barème de chaque atelier (petit objet) est contrôlé
 * ici (safeParse dans scoringRuleSummary) ; l'instantané publié, volumineux, est
 * renvoyé brut et contrôlé dans le navigateur, où le PDF est construit.
 */
export async function loadDocumentsData(
  tournamentId: string,
  withPublished: boolean,
): Promise<DocumentsData | ActionFailure> {
  const expired = await sessionExpired();
  if (expired) return expired;
  const { tournament } = await requireTournamentManager(tournamentId);
  const supabase = await createServerSupabase();
  // Prénoms des éducateur·rices : réservés aux personnes du tournoi (workshop_educators).
  const [workshops, educators, published] = await Promise.all([
    supabase.from("workshops").select("id, rule").eq("tournament_id", tournament.id),
    supabase.rpc("workshop_educators", { p_tournament_id: tournament.id }),
    withPublished
      ? supabase.rpc("staff_schedule", { p_tournament_id: tournament.id })
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (workshops.error) return rpcFailure(workshops.error);
  if (educators.error) return rpcFailure(educators.error);
  if (published.error) return rpcFailure(published.error);
  const rows = (workshops.data ?? []) as { id: string; rule: unknown }[];
  const educatorRows = (educators.data ?? []) as { workshop_id: string; educators: string | null }[];
  return {
    ok: true,
    appUrl: appBaseUrl(process.env),
    location: tournament.location ?? "",
    dates: publicPeriod(tournament.starts_on, tournament.ends_on),
    structureLogoUrl: visualPublicUrl(process.env.NEXT_PUBLIC_SUPABASE_URL, tournament.structureLogoPath),
    educators: Object.fromEntries(educatorRows.map((w) => [w.workshop_id, w.educators ?? ""])),
    ruleSummary: Object.fromEntries(rows.map((w) => [w.id, scoringRuleSummary(w.rule)])),
    published: published.data ?? null,
  };
}
