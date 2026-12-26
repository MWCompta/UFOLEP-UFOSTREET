import { SitePlanEditor } from "@/components/site-plan/SitePlanEditor";
import { SectionTitle } from "@/components/ui/SectionTitle";
import { sitePlanPublicUrl } from "@/lib/site-plan/image";
import { createServerSupabase } from "@/lib/supabase/server";
import { requireTournamentManager } from "@/lib/tournaments/access";

export default async function PlanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { tournament } = await requireTournamentManager(id);
  const supabase = await createServerSupabase();
  const [{ data: plan }, { data: workshops }] = await Promise.all([
    supabase.from("tournaments").select("site_plan_path").eq("id", tournament.id).maybeSingle(),
    supabase
      .from("workshops")
      .select("id, label, location_label, plan_x, plan_y")
      .eq("tournament_id", tournament.id)
      .order("sort_order")
      .order("id"),
  ]);
  const imageUrl = sitePlanPublicUrl(process.env.NEXT_PUBLIC_SUPABASE_URL, plan?.site_plan_path ?? null);
  const items = (workshops ?? []).map((w, i) => ({
    id: w.id as string,
    number: i + 1,
    label: w.location_label ? `${w.label} (${w.location_label})` : (w.label as string),
    x: w.plan_x === null ? null : Number(w.plan_x),
    y: w.plan_y === null ? null : Number(w.plan_y),
  }));
  return (
    <section className="panel flex flex-col gap-4 p-5">
      <SectionTitle>Plan du site</SectionTitle>
      <SitePlanEditor tournamentId={tournament.id} imageUrl={imageUrl} workshops={items} />
    </section>
  );
}
