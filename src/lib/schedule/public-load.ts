import "server-only";
import { notFound } from "next/navigation";
import { z } from "zod";
import { createServerSupabase } from "@/lib/supabase/server";
import { publicPeriod } from "@/lib/tournaments/upcoming";
import { publishedScheduleSchema, type PublishedSchedule } from "./published";

const planSchema = z.object({
  name: z.string(),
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
 * Lecture publique du planning publié et du plan du site (RPC `public_schedule` / `public_site_plan`).
 * `notFound()` si le tournoi est absent ou en brouillon ; `schedule = null` si rien n'est publié
 * ou si l'instantané est illisible (journalisé, jamais d'erreur 500).
 */
export async function loadPublicSchedule(slug: string): Promise<{
  tournament: { name: string; slug: string };
  schedule: PublishedSchedule | null;
  plan: { imageUrl: string | null; markers: ReturnType<typeof planMarkers> };
}> {
  const supabase = await createServerSupabase();
  const [scheduleRes, planRes] = await Promise.all([
    supabase.rpc("public_schedule", { p_slug: slug }),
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

  return { tournament: { name: planInfo.name, slug }, schedule, plan };
}

/**
 * Lieu et dates du tournoi publié, pour l'en-tête du PDF de la page (lecture
 * anonyme permise hors brouillon). Valeurs vides si la lecture échoue : le
 * PDF reste disponible.
 */
export async function loadPublicTournamentHeader(slug: string): Promise<{ location: string; dates: string }> {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("tournaments")
    .select("location, starts_on, ends_on")
    .eq("slug", slug)
    .neq("status", "draft")
    .maybeSingle();
  if (error) console.error("tournaments (en-tête PDF)", error.message);
  const row = data as { location: string | null; starts_on: string; ends_on: string } | null;
  return row
    ? { location: row.location ?? "", dates: publicPeriod(row.starts_on, row.ends_on) }
    : { location: "", dates: "" };
}
