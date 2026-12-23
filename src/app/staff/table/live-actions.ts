"use server";

import { z } from "zod";
import { slotDurations, type SlotRef } from "@/domain/live/clock";
import { failure, rpcFailure, type ActionFailure } from "@/lib/results/save";
import { createServerSupabase } from "@/lib/supabase/server";

/*
 * Pilotage du déroulé en direct par la table de marque (spec § 5.1–5.4, 5.6). Les
 * droits (table `scorekeeper` / `full` ou chargé), le tournoi en cours et le planning
 * publié sont vérifiés par les RPC (la base fait foi) ; ces actions valident la saisie
 * et ne transmettent jamais de durée reçue du navigateur.
 */

type Ok = { ok: true };

const uuid = z.string().uuid();
const isoInstant = z.string().refine((s) => !Number.isNaN(Date.parse(s)));

const slotSchema = z.union([
  z.object({
    dayIndex: z.number().int().min(0),
    kind: z.literal("round"),
    round: z.number().int(),
    breakIndex: z.null(),
  }),
  z.object({
    dayIndex: z.number().int().min(0),
    kind: z.literal("break"),
    round: z.null(),
    breakIndex: z.number().int(),
  }),
]);

/** Ce que `slotDurations` lit de l'instantané publié (contrôle léger : 10 ms de calcul par requête). */
const durationsScheduleSchema = z.object({
  snapshot: z.object({
    timeline: z.array(
      z.object({
        dayIndex: z.number().int(),
        kind: z.string(),
        round: z.number().int().nullable(),
        breakIndex: z.number().int().nullable(),
        start: isoInstant,
        end: isoInstant,
      }),
    ),
    matches: z.array(
      z.object({
        phase: z.enum(["rotation", "rupture"]),
        round: z.number().int().nullable(),
        breakIndex: z.number().int().nullable(),
        workshopId: z.string(),
      }),
    ),
    workshops: z.array(z.object({ id: z.string(), durationMinutes: z.number() })),
  }),
});

/** Nombre de caractères comme la base (`char_length`) : un emoji compte pour un. */
const charCount = (s: string) => [...s].length;

async function simple(
  rpc: "live_pause" | "live_resume" | "live_stop",
  tournamentId: string,
): Promise<Ok | ActionFailure> {
  if (!uuid.safeParse(tournamentId).success) return failure("FORBIDDEN");
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc(rpc, { p_tournament_id: tournamentId });
  return error ? rpcFailure(error) : { ok: true };
}

/**
 * Lance un créneau du déroulé publié : durées (jeu, créneau) calculées ici depuis
 * l'instantané publié lu en base (`slotDurations`), puis `live_launch` (créneau à
 * 6 h au plus de maintenant, longueur égale à celle prévue).
 */
export async function launchSlot(input: { tournamentId: string; slot: SlotRef }): Promise<Ok | ActionFailure> {
  const parsed = z.object({ tournamentId: uuid, slot: slotSchema }).safeParse(input);
  if (!parsed.success) return failure("LIVE_INVALID_SLOT");
  const { tournamentId, slot } = parsed.data;
  const supabase = await createServerSupabase();
  const schedule = await supabase.rpc("staff_schedule", { p_tournament_id: tournamentId });
  if (schedule.error) return rpcFailure(schedule.error);
  if (schedule.data == null) return failure("RESULTS_CLOSED");
  const published = durationsScheduleSchema.safeParse(schedule.data);
  if (!published.success) return failure("");
  let durations: { playSeconds: number; slotSeconds: number };
  try {
    durations = slotDurations(published.data.snapshot as Parameters<typeof slotDurations>[0], slot);
  } catch {
    return failure("LIVE_INVALID_SLOT");
  }
  const { error } = await supabase.rpc("live_launch", {
    p_tournament_id: tournamentId,
    p_day_index: slot.dayIndex,
    p_kind: slot.kind,
    p_round: slot.round,
    p_break_index: slot.breakIndex,
    p_play_seconds: durations.playSeconds,
    p_slot_seconds: durations.slotSeconds,
  });
  return error ? rpcFailure(error) : { ok: true };
}

/** Met le chrono en pause (créneau en cours). */
export async function pauseLive(tournamentId: string): Promise<Ok | ActionFailure> {
  return simple("live_pause", tournamentId);
}

/** Reprend après une pause : la durée de la pause s'ajoute au retard du jour (base). */
export async function resumeLive(tournamentId: string): Promise<Ok | ActionFailure> {
  return simple("live_resume", tournamentId);
}

/** Termine le créneau en cours tout de suite. */
export async function stopLive(tournamentId: string): Promise<Ok | ActionFailure> {
  return simple("live_stop", tournamentId);
}

/**
 * Retard manuel du jour (remplace le retard du jour) : minutes entières de −360 à 360,
 * à partir du début prévu `fromStart` d'une entrée du déroulé de ce jour.
 */
export async function setDelay(input: {
  tournamentId: string;
  dayIndex: number;
  minutes: number;
  fromStart: string;
}): Promise<Ok | ActionFailure> {
  const parsed = z
    .object({
      tournamentId: uuid,
      dayIndex: z.number().int().min(0),
      minutes: z.number().int().min(-360).max(360),
      fromStart: isoInstant,
    })
    .safeParse(input);
  if (!parsed.success) return failure("DELAY_INVALID");
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc("live_set_delay", {
    p_tournament_id: parsed.data.tournamentId,
    p_day_index: parsed.data.dayIndex,
    p_seconds: parsed.data.minutes * 60,
    p_from_start: parsed.data.fromStart,
  });
  return error ? rpcFailure(error) : { ok: true };
}

/**
 * Ferme (motif interne exigé, 500 caractères au plus) ou rouvre un atelier du tournoi.
 * L'atelier doit appartenir au tournoi piloté (sinon FORBIDDEN, sans appel).
 */
export async function setWorkshopClosed(input: {
  tournamentId: string;
  workshopId: string;
  closed: boolean;
  reason?: string;
}): Promise<Ok | ActionFailure> {
  const parsed = z
    .object({ tournamentId: uuid, workshopId: uuid, closed: z.boolean(), reason: z.string().optional() })
    .safeParse(input);
  if (!parsed.success) return failure("FORBIDDEN");
  const { tournamentId, workshopId, closed } = parsed.data;
  const reason = closed ? (parsed.data.reason ?? "").trim() : null;
  if (closed && !reason) return failure("CLOSE_REASON_REQUIRED");
  if (reason && charCount(reason) > 500) return failure("INVALID_REASON");
  const supabase = await createServerSupabase();
  const { data, error: readError } = await supabase
    .from("workshops")
    .select("tournament_id")
    .eq("id", workshopId)
    .maybeSingle();
  if (readError || (data as { tournament_id?: string } | null)?.tournament_id !== tournamentId)
    return failure("FORBIDDEN");
  const { error } = await supabase.rpc("set_workshop_closed", {
    p_workshop_id: workshopId,
    p_closed: closed,
    p_reason: reason,
  });
  return error ? rpcFailure(error) : { ok: true };
}

/** Écran géant : défilement, annonce (texte de 1 à 280 caractères), podium ou phase finale. */
export async function setScreen(input: {
  tournamentId: string;
  mode: "rotation" | "announcement" | "podium" | "finals";
  announcement?: string;
}): Promise<Ok | ActionFailure> {
  const parsed = z
    .object({
      tournamentId: uuid,
      mode: z.enum(["rotation", "announcement", "podium", "finals"]),
      announcement: z.string().optional(),
    })
    .safeParse(input);
  if (!parsed.success) return failure("SCREEN_INVALID");
  const { tournamentId, mode } = parsed.data;
  const text = mode === "announcement" ? (parsed.data.announcement ?? "").trim() : null;
  if (mode === "announcement" && (!text || charCount(text) > 280)) return failure("SCREEN_INVALID");
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc("set_screen", {
    p_tournament_id: tournamentId,
    p_mode: mode,
    p_announcement: text,
  });
  return error ? rpcFailure(error) : { ok: true };
}
