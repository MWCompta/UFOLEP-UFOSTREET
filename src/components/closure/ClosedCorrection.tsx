"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  correctClosedFinalForfeit,
  correctClosedFinalPeriod,
  correctClosedMatch,
} from "@/app/(tournoi)/espace/tournois/[id]/resultats/actions";
import { FinalMatchEntry, type FinalCorrection } from "@/components/finals/FinalMatchEntry";
import { MatchEntry, type MatchEntryProps } from "@/components/results/MatchEntry";
import { Button } from "@/components/ui/Button";
import { inputClass } from "@/components/ui/Field";
import { SectionTitle } from "@/components/ui/SectionTitle";
import type { PublishedSnapshot } from "@/domain/schedule/snapshot";
import type { ScoringRule } from "@/domain/scoring/rules";
import type { FinalsConfig } from "@/domain/tournament/finals";
import { publicFinalsSchema, type PublicFinals } from "@/lib/finals/schemas";
import { bracketView, qualificationUnits } from "@/lib/finals/views";
import { buildEntryMatches } from "@/lib/results/entries";
import { fullPublishedScheduleSchema, staffResultsSchema, type StaffResults } from "@/lib/results/schemas";
import { createBrowserSupabase } from "@/lib/supabase/browser";

type Props = {
  tournamentId: string;
  /** Adresse publique (phase finale, `public_finals`). */
  slug: string;
  settings: MatchEntryProps["settings"];
  /** Barème de chaque atelier ; null si illisible. */
  rules: Record<string, ScoringRule | null>;
  tieBreak: FinalsConfig["tieBreak"];
  /** Appelé après chaque correction enregistrée (propositions de qualification à recalculer). */
  onCorrected: () => void;
};

type Data = { snapshot: PublishedSnapshot; staff: StaffResults; finals: PublicFinals | null };

/** Planning publié, résultats (droits du chargé) et phase finale, lus dans le navigateur ; null si illisible. */
async function readData(tournamentId: string, slug: string): Promise<Data | null> {
  const supabase = createBrowserSupabase();
  const [schedule, staff, finals] = await Promise.all([
    supabase.rpc("staff_schedule", { p_tournament_id: tournamentId }),
    supabase.rpc("staff_results", { p_tournament_id: tournamentId }),
    supabase.rpc("public_finals", { p_slug: slug }),
  ]);
  for (const [name, res] of [
    ["staff_schedule", schedule],
    ["staff_results", staff],
    ["public_finals", finals],
  ] as const) {
    if (res.error) {
      console.error(name, res.error.message);
      return null;
    }
  }
  const s = fullPublishedScheduleSchema.safeParse(schedule.data);
  const r = staffResultsSchema.safeParse(staff.data);
  const f = finals.data == null ? null : publicFinalsSchema.safeParse(finals.data);
  if (!s.success || !r.success || (f !== null && !f.success)) {
    console.error("correction : forme invalide");
    return null;
  }
  return { snapshot: s.data.snapshot, staff: r.data, finals: f?.data ?? null };
}

const selectClass = `${inputClass} min-w-0`;

/**
 * « Corriger un score » (spec module 6a § 5.4) : tournoi terminé, chargé ou architecte. Choix de la
 * rencontre (tour, atelier ; ou rencontre de phase finale), saisie existante en mode correction (scores,
 * forfaits ; motif obligatoire ; cartes coachs, 11 Story et bonus figés), puis la fonction
 * `correct_closed_*` adaptée. Mêmes verrous qu'en cours de tournoi : la base fait foi.
 */
export function ClosedCorrection({ tournamentId, slug, settings, rules, tieBreak, onCorrected }: Props) {
  const [data, setData] = useState<Data | null | "error">(null);
  const [matchId, setMatchId] = useState("");
  const [finalId, setFinalId] = useState("");
  const request = useRef(0);
  const id = useId();

  const load = useCallback(async () => {
    const current = ++request.current;
    let next: Data | null;
    try {
      next = await readData(tournamentId, slug);
    } catch (error) {
      console.error("correction", error);
      next = null;
    }
    // Relecture en échec après une correction : les dernières données lues restent affichées.
    if (request.current === current) setData((prev) => next ?? (prev && prev !== "error" ? prev : "error"));
  }, [tournamentId, slug]);

  useEffect(() => {
    // Lecture au montage (navigateur) : l'état est mis à jour à la réponse.
    void load();
  }, [load]);

  const changed = useCallback(() => {
    void load();
    onCorrected();
  }, [load, onCorrected]);

  const ready = data !== null && data !== "error" ? data : null;
  const matches = useMemo(
    () =>
      ready ? buildEntryMatches(ready.snapshot, { staff: ready.staff, rules: new Map(Object.entries(rules)) }) : [],
    [ready, rules],
  );
  const finals = useMemo(() => {
    if (!ready?.finals) return [];
    const units = new Map(
      qualificationUnits(ready.snapshot.categories, ready.finals.groups).map((u) => [u.id, u.label]),
    );
    return ready.finals.categories.flatMap((cat) =>
      bracketView(cat, ready.finals!).rounds.flatMap((r) =>
        r.matches
          .filter((card) => card.teamA !== null && card.teamB !== null)
          .map((card) => ({
            card,
            match: cat.matches.find((x) => x.id === card.id)!,
            prelimRank: new Map(cat.seeds.map((s) => [s.teamId, s.prelimRank])),
            label: `${units.get(cat.categoryId) ?? "Phase finale"} · ${card.label}`,
          })),
      ),
    );
  }, [ready]);

  const teamLabel = useMemo(() => {
    const teams = new Map((ready?.snapshot.teams ?? []).map((t) => [t.teamId, t]));
    return (teamId: string) => {
      const t = teams.get(teamId);
      return t ? (t.number !== null ? `n° ${t.number} ${t.name}` : t.name) : "Équipe";
    };
  }, [ready]);
  const workshops = useMemo(
    () => (ready?.snapshot.workshops ?? []).map((w) => ({ id: w.id, label: w.label })),
    [ready],
  );

  const finalCorrection = useMemo<FinalCorrection>(
    () => ({
      savePeriod: (input) => correctClosedFinalPeriod(tournamentId, input),
      forfeit: (input) => correctClosedFinalForfeit(tournamentId, input),
    }),
    [tournamentId],
  );

  // Rencontres par tour (ou bloc), dans l'ordre du planning.
  const slots = new Map<string, typeof matches>();
  for (const m of matches) slots.set(m.slotLabel, [...(slots.get(m.slotLabel) ?? []), m]);
  const chosen = matches.find((m) => m.matchId === matchId);
  const chosenFinal = finals.find((f) => f.card.id === finalId);

  return (
    <section aria-labelledby={`${id}-title`} className="panel flex min-w-0 flex-col gap-3 p-5">
      <SectionTitle id={`${id}-title`}>Corriger un score</SectionTitle>
      <p className="text-sm">
        Scores et forfaits seulement, avec un motif obligatoire (journal des corrections). Les cartes coachs, le 11
        Story et les bonus ne changent plus ; une rencontre préliminaire d&apos;une catégorie qualifiée en phase finale
        reste verrouillée.
      </p>

      {data === null && (
        <p role="status" className="text-sm">
          Chargement…
        </p>
      )}
      {data === "error" && (
        <div role="alert" className="flex flex-col gap-2 border-2 border-l-8 border-accent bg-background p-3">
          <p>Les rencontres ne peuvent pas être chargées pour le moment.</p>
          <Button
            type="button"
            variant="neutral"
            className="w-fit"
            onClick={() => {
              setData(null);
              void load();
            }}
          >
            Réessayer
          </Button>
        </div>
      )}

      {ready && (
        <>
          <label htmlFor={`${id}-match`} className="font-heading text-lg leading-tight tracking-wide">
            Rencontre préliminaire
          </label>
          <select
            id={`${id}-match`}
            value={matchId}
            onChange={(e) => setMatchId(e.target.value)}
            className={selectClass}
          >
            <option value="">{matches.length === 0 ? "Aucune rencontre" : "Choisir une rencontre"}</option>
            {[...slots].map(([slot, list]) => (
              <optgroup key={slot} label={slot}>
                {list.map((m) => (
                  <option key={m.matchId} value={m.matchId}>
                    {`${m.slotLabel} · ${m.workshopLabel} · ${m.teams.map((t) => t.label).join(" – ")}${m.current ? "" : " (sans résultat)"}`}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          {chosen &&
            (chosen.rule ? (
              <MatchEntry
                key={chosen.matchId}
                tournamentId={tournamentId}
                matchId={chosen.matchId}
                title={`${chosen.slotLabel} · ${chosen.workshopLabel}`}
                subtitle={[chosen.categoryLabel, chosen.locationLabel].filter(Boolean).join(" · ")}
                rule={chosen.rule}
                teams={chosen.teams}
                current={chosen.current}
                forfeitTeamIds={[]}
                deadline={null}
                late
                table
                closed
                settings={settings}
                saveAction={correctClosedMatch}
                onSaved={changed}
              />
            ) : (
              <p role="alert" className="border-2 border-l-8 border-accent bg-background p-2 text-sm font-semibold">
                Barème de l&apos;atelier illisible : correction impossible.
              </p>
            ))}

          {finals.length > 0 && (
            <>
              <label htmlFor={`${id}-final`} className="font-heading text-lg leading-tight tracking-wide">
                Rencontre de phase finale
              </label>
              <select
                id={`${id}-final`}
                value={finalId}
                onChange={(e) => setFinalId(e.target.value)}
                className={selectClass}
              >
                <option value="">Choisir une rencontre</option>
                {finals.map((f) => (
                  <option key={f.card.id} value={f.card.id}>
                    {`${f.label} · ${teamLabel(f.card.teamA!)} – ${teamLabel(f.card.teamB!)}`}
                  </option>
                ))}
              </select>
              {chosenFinal && (
                <ul className="flex flex-col">
                  <FinalMatchEntry
                    key={chosenFinal.card.id}
                    match={chosenFinal.match}
                    card={chosenFinal.card}
                    tieBreak={tieBreak}
                    prelimRank={chosenFinal.prelimRank}
                    teamLabel={teamLabel}
                    workshops={workshops}
                    readOnly={false}
                    onChanged={changed}
                    correction={finalCorrection}
                  />
                </ul>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
