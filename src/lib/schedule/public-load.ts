import "server-only";
import { notFound } from "next/navigation";
import { cache } from "react";
import { z } from "zod";
import type { StandingsSnapshot } from "@/domain/ranking/standings";
import { parseStandingsSnapshot } from "@/lib/results/public-standings";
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

/** `public_schedule` brut, lu une fois par requête (planning et classement le partagent). */
const fetchPublicSchedule = cache(async (slug: string) => {
  const supabase = await createServerSupabase();
  return supabase.rpc("public_schedule", { p_slug: slug });
});

/**
 * Instantané réduit au classement (`/t/<slug>/classement`), lu dans la même réponse
 * `public_schedule` que `loadPublicSchedule` ; null si rien n'est publié ou illisible.
 */
export const loadPublicStandingsSnapshot = cache(async function loadPublicStandingsSnapshot(
  slug: string,
): Promise<StandingsSnapshot | null> {
  const res = await fetchPublicSchedule(slug);
  if (res.error || res.data == null) return null;
  const snapshot = parseStandingsSnapshot((res.data as { snapshot?: unknown }).snapshot);
  if (!snapshot) console.error("public_schedule : instantané illisible pour le classement");
  return snapshot;
});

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
  const supabase = await createServerSupabase();
  const [scheduleRes, planRes] = await Promise.all([
    fetchPublicSchedule(slug),
    supabase.rpc("public_site_plan", { p_slug: slug }),
  ]);

  // `public_site_plan` est null exactement pour un tournoi absent ou en brouillon.
  const planData = planRes.error ? null : planSchema.safeParse(planRes.data);
  if (planRes.error) console.error("public_site_plan", planRes.error.message);
  else if (planData && !planData.success) console.error("public_site_plan : forme invalide", planData.error.message);
  if (!planData?.success) notFound();
  const planInfo = planData.data;

  let schedule: PublishedSchedule | null = null;
  if (scheduleRes.error) console.error("public_schedule", scheduleRes.error.message);
  else if (scheduleRes.data != null) {
    const parsed = publishedScheduleSchema.safeParse(scheduleRes.data);
    if (parsed.success) schedule = parsed.data;
    else console.error("public_schedule : forme invalide", parsed.error.message);
  }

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
