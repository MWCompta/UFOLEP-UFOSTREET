import "server-only";
import { notFound } from "next/navigation";
import { z } from "zod";
import { createServerSupabase } from "@/lib/supabase/server";
import { publishedScheduleSchema, type PublishedSchedule } from "./published";

const planSchema = z.object({
  imagePath: z.string().nullable(),
  markers: z.array(z.object({ workshopId: z.string(), label: z.string(), x: z.number(), y: z.number() })),
});

export type PublicPlanMarker = z.infer<typeof planSchema>["markers"][number];

/**
 * Lecture publique du planning publié et du plan du site (RPC `public_schedule` / `public_site_plan`).
 * `notFound()` si le tournoi est absent ou en brouillon ; `schedule = null` si rien n'est publié
 * ou si l'instantané est illisible (journalisé, jamais d'erreur 500).
 */
export async function loadPublicSchedule(slug: string): Promise<{
  tournament: { name: string; slug: string };
  schedule: PublishedSchedule | null;
  plan: { imageUrl: string | null; markers: PublicPlanMarker[] };
}> {
  const supabase = await createServerSupabase();
  const { data: row } = await supabase
    .from("tournaments")
    .select("name, slug")
    .eq("slug", slug)
    .neq("status", "draft")
    .maybeSingle();
  if (!row) notFound();

  const [scheduleRes, planRes] = await Promise.all([
    supabase.rpc("public_schedule", { p_slug: slug }),
    supabase.rpc("public_site_plan", { p_slug: slug }),
  ]);

  let schedule: PublishedSchedule | null = null;
  if (scheduleRes.error) console.error("public_schedule", scheduleRes.error.message);
  else if (scheduleRes.data != null) {
    const parsed = publishedScheduleSchema.safeParse(scheduleRes.data);
    if (parsed.success) schedule = parsed.data;
    else console.error("public_schedule : forme invalide", parsed.error.message);
  }

  let plan: { imageUrl: string | null; markers: PublicPlanMarker[] } = { imageUrl: null, markers: [] };
  if (planRes.error) console.error("public_site_plan", planRes.error.message);
  else if (planRes.data != null) {
    const parsed = planSchema.safeParse(planRes.data);
    if (parsed.success) {
      const path = parsed.data.imagePath;
      plan = {
        imageUrl: path ? supabase.storage.from("tournament-assets").getPublicUrl(path).data.publicUrl : null,
        markers: parsed.data.markers,
      };
    } else console.error("public_site_plan : forme invalide", parsed.error.message);
  }

  return { tournament: { name: row.name as string, slug: row.slug as string }, schedule, plan };
}

/** Repères du plan numérotés selon l'ordre des ateliers de l'instantané. */
export function numberedMarkers(markers: PublicPlanMarker[], workshops: { id: string; locationLabel: string }[]) {
  return markers.map((m, i) => {
    const idx = workshops.findIndex((w) => w.id === m.workshopId);
    const loc = idx >= 0 ? workshops[idx].locationLabel : "";
    return {
      ...m,
      label: loc ? `${m.label} (${loc})` : m.label,
      number: idx >= 0 ? idx + 1 : workshops.length + i + 1,
    };
  });
}
