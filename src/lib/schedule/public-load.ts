import "server-only";
import { notFound } from "next/navigation";
import { cache } from "react";
import { z } from "zod";
import { createServerSupabase } from "@/lib/supabase/server";
import { publishedScheduleSchema, type PublishedSchedule } from "./published";

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const planSchema = z.object({
  name: z.string(),
  location: z.string(),
  startsOn: ymd,
  endsOn: ymd,
  imagePath: z.string().nullable(),
  markers: z.array(
    z.object({
      workshopId: z.string(),
      number: z.number(),
      label: z.string(),
      locationLabel: z.string().nullable(),
      x: z.number(),
      y: z.number(),
    }),
  ),
});

export type PublicPlanMarker = z.infer<typeof planSchema>["markers"][number];

/** Repères pour `SitePlanView` : numéro et libellé (avec lieu) fournis par la base, comme l'éditeur. */
export function planMarkers(markers: PublicPlanMarker[]) {
  return markers.map((m) => ({
    workshopId: m.workshopId,
    number: m.number,
    label: m.locationLabel ? `${m.label} (${m.locationLabel})` : m.label,
    x: m.x,
    y: m.y,
  }));
}

/**
 * Lectures publiques brutes du planning publié et du plan du site (RPC `public_schedule` /
 * `public_site_plan`), mémorisées par requête : `loadPublicSchedule` et `loadPublicNav` les partagent.
 */
const readPublic = cache(async function readPublic(slug: string) {
  const supabase = await createServerSupabase();
  const [scheduleRes, planRes] = await Promise.all([
    supabase.rpc("public_schedule", { p_slug: slug }),
    supabase.rpc("public_site_plan", { p_slug: slug }),
  ]);
  return { supabase, scheduleRes, planRes };
});

type RpcResult = { data: unknown; error: { message: string } | null };

/** Planning publié lisible, sinon null (erreur ou forme invalide journalisées, jamais d'exception). */
function parseSchedule(scheduleRes: RpcResult): PublishedSchedule | null {
  if (scheduleRes.error) {
    console.error("public_schedule", scheduleRes.error.message);
    return null;
  }
  if (scheduleRes.data == null) return null;
  const parsed = publishedScheduleSchema.safeParse(scheduleRes.data);
  if (parsed.success) return parsed.data;
  console.error("public_schedule : forme invalide", parsed.error.message);
  return null;
}

/** Plan du site lisible, sinon null (erreur ou forme invalide journalisées). */
function parsePlan(planRes: RpcResult) {
  if (planRes.error) {
    console.error("public_site_plan", planRes.error.message);
    return null;
  }
  const parsed = planSchema.safeParse(planRes.data);
  if (parsed.success) return parsed.data;
  // `public_site_plan` est null exactement pour un tournoi absent ou en brouillon : pas une anomalie.
  if (planRes.data != null) console.error("public_site_plan : forme invalide", parsed.error.message);
  return null;
}

/**
 * Mémorisée par requête (`cache`) : `generateMetadata` et la page partagent une seule lecture.
 * Lecture publique du planning publié et du plan du site (RPC `public_schedule` / `public_site_plan`).
 * `notFound()` si le tournoi est absent ou en brouillon ; `schedule = null` si rien n'est publié
 * ou si l'instantané est illisible (journalisé, jamais d'erreur 500).
 */
export const loadPublicSchedule = cache(async function loadPublicSchedule(slug: string): Promise<{
  /** Lieu et dates (AAAA-MM-JJ) pour l'en-tête des PDF de page. */
  tournament: { name: string; slug: string; location: string; startsOn: string; endsOn: string };
  schedule: PublishedSchedule | null;
  plan: { imageUrl: string | null; markers: ReturnType<typeof planMarkers> };
}> {
  const { supabase, scheduleRes, planRes } = await readPublic(slug);
  const planInfo = parsePlan(planRes);
  if (!planInfo) notFound();
  const schedule = parseSchedule(scheduleRes);

  const path = planInfo.imagePath;
  const plan = {
    imageUrl: path ? supabase.storage.from("tournament-assets").getPublicUrl(path).data.publicUrl : null,
    markers: planMarkers(planInfo.markers),
  };

  return {
    tournament: {
      name: planInfo.name,
      slug,
      location: planInfo.location,
      startsOn: planInfo.startsOn,
      endsOn: planInfo.endsOn,
    },
    schedule,
    plan,
  };
});

/**
 * Lecture tolérante pour la page du tournoi, l'inscription et le haut des sous-pages (rubriques) : ces
 * pages lisent déjà le tournoi elles-mêmes (404 si absent ou brouillon). Une RPC en erreur ou de forme
 * inattendue n'est jamais un 404 : planning et plan sont alors simplement absents (rubriques réduites).
 */
export async function loadPublicNav(slug: string): Promise<{ schedule: PublishedSchedule | null; planImageUrl: string | null }> {
  const { supabase, scheduleRes, planRes } = await readPublic(slug);
  const path = parsePlan(planRes)?.imagePath ?? null;
  return {
    schedule: parseSchedule(scheduleRes),
    planImageUrl: path ? supabase.storage.from("tournament-assets").getPublicUrl(path).data.publicUrl : null,
  };
}
