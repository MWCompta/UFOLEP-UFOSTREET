import Link from "next/link";
import { TeamForm, type CategoryOption } from "@/components/registration/TeamForm";
import type { GenderRule } from "@/domain/tournament/eligibility";
import { createServerSupabase } from "@/lib/supabase/server";
import { requireTournamentManager } from "@/lib/tournaments/access";
import { addTeamManually } from "../actions";
import { NOTICE } from "@/components/espace/TournamentFlash";

export default async function NewTeamPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { tournament: t } = await requireTournamentManager(id);

  const supabase = await createServerSupabase();
  const { data: cats } = await supabase
    .from("tournament_categories")
    .select("id, label, birth_year_min, birth_year_max, gender_rule")
    .eq("tournament_id", id)
    .order("sort_order");
  const categories: CategoryOption[] = (cats ?? []).map((c) => ({
    id: c.id as string,
    label: c.label as string,
    birthYearMin: c.birth_year_min as number | null,
    birthYearMax: c.birth_year_max as number | null,
    genderRule: c.gender_rule as GenderRule,
  }));

  return (
    <>
      <Link href={`/espace/tournois/${t.id}/equipes`} className="text-sm text-primary underline">
        Retour aux équipes
      </Link>
      <h2 className="font-heading text-xl">Ajouter une équipe</h2>
      <p className="text-sm text-muted">
        Inscription manuelle : l&apos;équipe est enregistrée directement comme présente et reçoit son numéro.
        Possible tant que le tournoi accepte des inscriptions ou est en cours.
      </p>
      {categories.length === 0 || !t.settingsValid ? (
        <p role="status" className={NOTICE.info}>
          Définissez d&apos;abord les catégories et les réglages d&apos;inscription du tournoi.
        </p>
      ) : (
        <TeamForm
          slug={t.slug}
          startsOn={t.starts_on}
          categories={categories}
          rules={t.settings.registration}
          submitAction={addTeamManually.bind(null, t.id)}
        />
      )}
    </>
  );
}
