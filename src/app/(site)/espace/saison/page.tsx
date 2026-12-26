import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SeasonDashboard } from "@/components/season/SeasonDashboard";
import { Button } from "@/components/ui/Button";
import { Field, Select } from "@/components/ui/Field";
import { getSessionUser } from "@/lib/auth/session";
import { isArchitect, type SessionUser } from "@/lib/auth/session-model";
import { statsCommitteeIds } from "@/lib/season/access";
import { createServerSupabase } from "@/lib/supabase/server";
import { decidePersonPair, undoPersonPair } from "./actions";

/** Valeur du périmètre « National » (architecte seulement). */
const NATIONAL = "national";

/** Comités où l'utilisateur est responsable de comité ou chargé·e de tournoi. */
function scopeCommitteeIds(user: SessionUser): string[] {
  const ids = user.roles
    .filter((r) => (r.role === "committee_manager" || r.role === "tournament_manager") && r.committeeId !== null)
    .map((r) => r.committeeId as string);
  return [...new Set(ids)];
}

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
  const seasons = (seasonsRes.data ?? []) as { id: string; label: string; is_current: boolean }[];
  const committees = ((committeesRes.data ?? []) as { id: string; code: string; name: string }[]).sort((a, b) =>
    a.code.localeCompare(b.code, "fr", { numeric: true }),
  );

  const season = seasons.find((s) => s.id === sp.saison) ?? seasons.find((s) => s.is_current) ?? seasons[0];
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
      <Link href="/espace" className="text-sm text-primary underline">
        Mon espace
      </Link>
      <h1 className="font-heading text-3xl">Saison</h1>
      {!season || !scope ? (
        <p role="alert" className="rounded border border-primary p-3">
          {seasonsRes.error || committeesRes.error
            ? "La saison ne peut pas être chargée pour le moment. Réessayez plus tard."
            : "Aucune saison n'est définie."}
        </p>
      ) : (
        <>
          <form className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-end">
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
          {scopes.length === 1 && <p className="text-sm">Périmètre : {scope.label}</p>}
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
    </>
  );
}

export default function SeasonPage({
  searchParams,
}: {
  searchParams: Promise<{ saison?: string; perimetre?: string }>;
}) {
  return (
    <main className="panel mx-auto my-4 flex w-[calc(100%-1.5rem)] max-w-5xl min-w-0 flex-col gap-6 p-4 md:my-8 md:p-6">
      <Suspense fallback={<p>Chargement…</p>}>
        <SeasonContent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
