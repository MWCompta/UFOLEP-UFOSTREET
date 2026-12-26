import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SeasonDashboard } from "@/components/season/SeasonDashboard";
import { NOTICE } from "@/components/espace/TournamentFlash";
import { Button } from "@/components/ui/Button";
import { Field, Select } from "@/components/ui/Field";
import { PageHero } from "@/components/ui/PageHero";
import { getSessionUser } from "@/lib/auth/session";
import { isArchitect } from "@/lib/auth/session-model";
import { pickSeason, scopeCommitteeIds, sortCommittees, statsCommitteeIds } from "@/lib/season/access";
import { createServerSupabase } from "@/lib/supabase/server";
import { decidePersonPair, undoPersonPair } from "./actions";

/** Valeur du périmètre « National » (architecte seulement). */
const NATIONAL = "national";

/**
 * Page « Saison » (spec module 6c § 6.3, § 6.4) : architecte (vue nationale ou un comité) ou
 * responsable / chargé·e de comité (leurs comités). Lectures légères seulement (accès, saisons,
 * comités) : totaux, personnes en double possible et export sont lus et mis en forme dans le
 * navigateur (limite CPU des Workers).
 */
async function SeasonContent({ searchParams }: { searchParams: Promise<{ saison?: string; perimetre?: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/connexion");
  const architect = isArchitect(user);
  const ownIds = scopeCommitteeIds(user);
  if (!architect && ownIds.length === 0) redirect("/espace");
  const sp = await searchParams;

  const supabase = await createServerSupabase();
  const [seasonsRes, committeesRes] = await Promise.all([
    supabase.from("seasons").select("id, label, is_current").order("starts_on", { ascending: false }),
    architect
      ? supabase.from("committees").select("id, code, name")
      : supabase.from("committees").select("id, code, name").in("id", ownIds),
  ]);
  if (seasonsRes.error) console.error("seasons", seasonsRes.error.message);
  if (committeesRes.error) console.error("committees", committeesRes.error.message);
  const seasons = (seasonsRes.data ?? []) as {
    id: string;
    label: string;
    is_current: boolean;
  }[];
  const committees = sortCommittees((committeesRes.data ?? []) as { id: string; code: string; name: string }[]);

  const season = pickSeason(seasons, sp.saison);
  const scopes = [
    ...(architect ? [{ value: NATIONAL, label: "National" }] : []),
    ...committees.map((c) => ({ value: c.id, label: `${c.code} – ${c.name}` })),
  ];
  const scope = scopes.find((s) => s.value === sp.perimetre) ?? scopes[0];

  // Tournois dont l'onglet Statistiques est ouvert à l'utilisateur (règle de can_manage_tournament) :
  // null = tous (architecte) ; une seule lecture pour la saison.
  const statsCommittees = statsCommitteeIds(user);
  let statsTournamentIds: string[] | null = null;
  if (statsCommittees !== null) {
    statsTournamentIds = [];
    if (season && statsCommittees.length > 0) {
      const { data, error } = await supabase
        .from("tournaments")
        .select("id")
        .eq("season_id", season.id)
        .in("committee_id", statsCommittees);
      if (error) console.error("tournaments", error.message);
      statsTournamentIds = ((data ?? []) as { id: string }[]).map((t) => t.id);
    }
  }

  return (
    <>
      <PageHero eyebrow={season ? `Saison ${season.label}` : "Mon espace"} title="Saison">
        <p>
          {scope ? `Périmètre : ${scope.label}. ` : ""}Totaux, fidélisation et comparaison des tournois de la saison.
        </p>
      </PageHero>
      <div className="mx-auto flex w-full max-w-6xl min-w-0 flex-col gap-7 px-4 pt-6 pb-14">
        <Link href="/espace" className="self-start text-sm font-semibold underline">
          <span aria-hidden="true">←</span> Mon espace
        </Link>
        {!season || !scope ? (
          <p role="alert" className={NOTICE.alert}>
            {seasonsRes.error || committeesRes.error
              ? "La saison ne peut pas être chargée pour le moment. Réessayez plus tard."
              : "Aucune saison n'est définie."}
          </p>
        ) : (
          <>
            <form className="panel flex flex-col gap-4 p-5 sm:flex-row sm:flex-wrap sm:items-end">
              <Field label="Saison">
                <Select name="saison" defaultValue={season.id}>
                  {seasons.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </Select>
              </Field>
              {scopes.length > 1 && (
                <Field label="Périmètre">
                  <Select name="perimetre" defaultValue={scope.value}>
                    {scopes.map((s) => (
                      <option key={s.value} value={s.value}>
                        {s.label}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              <Button variant="secondary" className="self-start sm:self-auto">
                Afficher
              </Button>
            </form>
            <SeasonDashboard
              key={`${season.id}:${scope.value}`}
              seasonId={season.id}
              committeeId={scope.value === NATIONAL ? null : scope.value}
              seasonLabel={season.label}
              scopeLabel={scope.label}
              statsTournamentIds={statsTournamentIds}
              decidePersonPair={decidePersonPair}
              undoPersonPair={undoPersonPair}
            />
          </>
        )}
      </div>
    </>
  );
}

export default function SeasonPage({
  searchParams,
}: {
  searchParams: Promise<{ saison?: string; perimetre?: string }>;
}) {
  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <Suspense fallback={<p className="mx-auto w-full max-w-6xl px-4 py-8">Chargement…</p>}>
        <SeasonContent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
