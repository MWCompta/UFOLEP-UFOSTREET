import Link from "next/link";
import { notFound } from "next/navigation";
import { TeamForm, type CategoryOption } from "@/components/registration/TeamForm";
import { isRegistrationOpen } from "@/lib/registration/open";
import { createServerSupabase } from "@/lib/supabase/server";
import { TOURNAMENT_COLUMNS, toTournamentRow } from "@/lib/tournaments/access";
import type { GenderRule } from "@/domain/tournament/eligibility";

export default async function RegistrationPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const supabase = await createServerSupabase();
  const { data: row } = await supabase
    .from("tournaments")
    .select(TOURNAMENT_COLUMNS)
    .eq("slug", slug)
    .neq("status", "draft")
    .maybeSingle();
  if (!row) notFound();
  const t = toTournamentRow(row as Record<string, unknown>);

  const back = (
    <Link href={`/t/${t.slug}`} className="text-sm text-primary underline">
      Retour au tournoi
    </Link>
  );

  if (!isRegistrationOpen(t, new Date())) {
    return (
      <main className="panel mx-auto my-4 flex w-[calc(100%-1.5rem)] max-w-2xl flex-col gap-4 p-4 md:my-8 md:p-6">
        {back}
        <h1 className="font-heading text-3xl">{t.name}</h1>
        <p role="status" className="rounded border border-muted bg-surface p-3 text-sm">
          Les inscriptions ne sont pas ouvertes pour ce tournoi.
        </p>
      </main>
    );
  }

  const { data: cats } = await supabase
    .from("tournament_categories")
    .select("id, label, birth_year_min, birth_year_max, gender_rule")
    .eq("tournament_id", t.id)
    .order("sort_order");
  const categories: CategoryOption[] = (cats ?? []).map((c) => ({
    id: c.id as string,
    label: c.label as string,
    birthYearMin: c.birth_year_min as number | null,
    birthYearMax: c.birth_year_max as number | null,
    genderRule: c.gender_rule as GenderRule,
  }));

  return (
    <main className="panel mx-auto my-4 flex w-[calc(100%-1.5rem)] max-w-2xl flex-col gap-4 p-4 md:my-8 md:p-6">
      {back}
      <h1 className="font-heading text-3xl">Inscrire une équipe</h1>
      <p className="text-muted">{t.name}</p>
      {categories.length === 0 ? (
        <p role="status" className="rounded border border-muted bg-surface p-3 text-sm">
          Les catégories ne sont pas encore définies : les inscriptions ne peuvent pas être enregistrées.
        </p>
      ) : (
        <TeamForm slug={t.slug} startsOn={t.starts_on} categories={categories} rules={t.settings.registration} />
      )}
    </main>
  );
}
