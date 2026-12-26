import Link from "next/link";
import { notFound } from "next/navigation";
import { SoloForm } from "@/components/registration/SoloForm";
import { TeamForm, type CategoryOption } from "@/components/registration/TeamForm";
import { TournamentBar } from "@/components/public/TournamentBar";
import { PageViewPing } from "@/components/stats/PageViewPing";
import { isRegistrationOpen } from "@/lib/registration/open";
import { createServerSupabase } from "@/lib/supabase/server";
import { TOURNAMENT_COLUMNS, toTournamentRow } from "@/lib/tournaments/access";
import type { GenderRule } from "@/domain/tournament/eligibility";

export default async function RegistrationPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ mode?: string }>;
}) {
  const { slug } = await params;
  const { mode } = await searchParams;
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
      <main className="flex min-w-0 flex-1 flex-col">
        <TournamentBar slug={t.slug} name={t.name} current={null} />
        <div className="panel mx-auto my-6 flex w-[calc(100%-1.5rem)] max-w-2xl flex-col gap-4 p-4 md:my-10 md:p-6">
          <PageViewPing slug={t.slug} />
          {back}
          <h1 className="font-heading text-4xl leading-none font-normal sm:text-5xl">{t.name}</h1>
          <p role="status" className="rounded border border-muted bg-surface p-3 text-sm">
            Les inscriptions ne sont pas ouvertes pour ce tournoi.
          </p>
        </div>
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

  if (categories.length === 0) {
    return (
      <main className="flex min-w-0 flex-1 flex-col">
        <TournamentBar slug={t.slug} name={t.name} current={null} />
        <div className="panel mx-auto my-6 flex w-[calc(100%-1.5rem)] max-w-2xl flex-col gap-4 p-4 md:my-10 md:p-6">
          <PageViewPing slug={t.slug} />
          {back}
          <h1 className="font-heading text-4xl leading-none font-normal sm:text-5xl">S&apos;inscrire</h1>
          <p className="text-muted">{t.name}</p>
          <p role="status" className="rounded border border-muted bg-surface p-3 text-sm">
            Les catégories ne sont pas encore définies : les inscriptions ne peuvent pas être enregistrées.
          </p>
        </div>
      </main>
    );
  }

  // Premier écran : deux grands choix. Le choix se lit dans l'adresse (?mode=equipe | seul).
  if (mode !== "equipe" && mode !== "seul") {
    const choiceClass =
      "sticker flex min-h-32 flex-col justify-center gap-1 border-2 border-primary bg-background p-5 text-left hover:bg-secondary/25 focus-visible:outline-4 focus-visible:outline-offset-4 focus-visible:outline-accent";
    return (
      <main className="flex min-w-0 flex-1 flex-col">
        <TournamentBar slug={t.slug} name={t.name} current={null} />
        <div className="panel mx-auto my-6 flex w-[calc(100%-1.5rem)] max-w-2xl flex-col gap-4 p-4 md:my-10 md:p-6">
          <PageViewPing slug={t.slug} />
          {back}
          <h1 className="font-heading text-4xl leading-none font-normal sm:text-5xl">S&apos;inscrire</h1>
          <p className="text-muted">{t.name}</p>
          <nav aria-label="Type d'inscription" className="grid gap-4 md:grid-cols-2">
            <Link href={`/t/${t.slug}/inscription?mode=equipe`} className={choiceClass}>
              <span className="font-heading text-2xl">Inscrire une équipe complète</span>
              <span className="text-sm text-muted">Vous avez déjà vos joueur·ses : un·e référent·e inscrit toute l&apos;équipe.</span>
            </Link>
            <Link href={`/t/${t.slug}/inscription?mode=seul`} className={choiceClass}>
              <span className="font-heading text-2xl">M&apos;inscrire seul·e et jouer avec d&apos;autres</span>
              <span className="text-sm text-muted">L&apos;organisateur vous placera dans une équipe.</span>
            </Link>
          </nav>
        </div>
      </main>
    );
  }

  const choose = (
    <Link href={`/t/${t.slug}/inscription`} className="text-sm text-primary underline">
      Changer de type d&apos;inscription
    </Link>
  );

  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <TournamentBar slug={t.slug} name={t.name} current={null} />
      <div className="panel mx-auto my-6 flex w-[calc(100%-1.5rem)] max-w-2xl flex-col gap-4 p-4 md:my-10 md:p-6">
        <PageViewPing slug={t.slug} />
        {back}
        {choose}
        <h1 className="font-heading text-4xl leading-none font-normal sm:text-5xl">
          {mode === "seul" ? "M'inscrire seul·e" : "Inscrire une équipe"}
        </h1>
        <p className="text-muted">{t.name}</p>
        {mode === "seul" ? (
          <SoloForm slug={t.slug} startsOn={t.starts_on} categories={categories} rules={t.settings.registration} />
        ) : (
          <TeamForm slug={t.slug} startsOn={t.starts_on} categories={categories} rules={t.settings.registration} />
        )}
      </div>
    </main>
  );
}
