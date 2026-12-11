"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { saveMatchResult, declareDayForfeit } from "@/app/staff/saisie/actions";
import { createFreeMatch, saveStoryResult, setTieDraw } from "@/app/staff/table/actions";
import { currentRound } from "@/domain/ranking/deadlines";
import { computeStandings, REST_POINTS } from "@/domain/ranking/standings";
import type { PublishedSnapshot } from "@/domain/schedule/snapshot";
import type { ScoringRule } from "@/domain/scoring/rules";
import { rpcErrorCode } from "@/lib/access-requests/errors";
import { buildEntryMatches, type EntryMatch } from "@/lib/results/entries";
import { staffResultsSchema, type StaffResults } from "@/lib/results/schemas";
import {
  storyRule,
  tableCells,
  tableColumns,
  tiedGroups,
  type CellState,
  type TableCell,
  type TableColumn,
} from "@/lib/results/table";
import { createBrowserSupabase } from "@/lib/supabase/browser";
import { tournamentErrorMessage } from "@/lib/tournaments/errors";
import { CorrectionDialog } from "./CorrectionDialog";
import { FreeMatchForm } from "./FreeMatchForm";
import { StoryPanel } from "./StoryPanel";
import { TeamsPanel } from "./TeamsPanel";
import { TieDraw } from "./TieDraw";

const REFRESH_MS = 10_000;

export type ScoreTableProps = {
  tournamentId: string;
  snapshot: PublishedSnapshot;
  settings: { forfeitPoints: number; forfeitScore: number; coachCards: boolean; storyChallenge: boolean };
  rules: Record<string, ScoringRule | null>;
  /** Tournoi terminé : consultation et tirage au sort seulement. */
  readOnly: boolean;
};

const hhmm = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
const hms = new Intl.DateTimeFormat("fr-FR", { timeStyle: "medium", timeZone: "Europe/Paris" });
const dayLabel = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

const STATE_LABELS: Record<CellState, string> = {
  missing: "manquant",
  upcoming: "à venir",
  saved: "saisi ✓",
  forfeit: "forfait",
  corrected: "corrigé",
};
const STATE_CLASSES: Record<CellState, string> = {
  missing: "border-2 border-primary font-semibold text-primary",
  upcoming: "border border-dashed border-muted text-muted",
  saved: "border border-muted",
  forfeit: "border border-muted italic",
  corrected: "border border-muted underline decoration-dotted",
};

type Open = { kind: "match"; matchId: string } | { kind: "free"; breakIndex: number; workshopId: string } | null;

/** Jour affiché d'abord : le premier dont le déroulé n'est pas terminé, sinon le dernier. */
function defaultDay(snapshot: PublishedSnapshot, now: Date): number {
  const t = now.getTime();
  const days = snapshot.days.map((d) => d.dayIndex);
  const open = days.find((d) => snapshot.timeline.some((e) => e.dayIndex === d && Date.parse(e.end) > t));
  return open ?? days[days.length - 1] ?? 0;
}

/**
 * Table de marque : grille ateliers × tours du jour (états des rencontres), saisie
 * et correction, forfaits de journée, 11 Story, cartes restantes et tirages au sort.
 * Les résultats sont lus dans le navigateur (staff_results) toutes les 10 s ; le
 * classement (égalités à départager) est calculé ici.
 */
export function ScoreTable(props: ScoreTableProps) {
  const { tournamentId, snapshot, settings, readOnly } = props;
  const supabase = useMemo(() => createBrowserSupabase(), []);
  const rules = useMemo(() => new Map(Object.entries(props.rules)), [props.rules]);
  const [staff, setStaff] = useState<StaffResults | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [refreshedAt, setRefreshedAt] = useState<Date | null>(null);
  const [category, setCategory] = useState("all");
  const [day, setDay] = useState(() => defaultDay(snapshot, new Date()));
  const [open, setOpen] = useState<Open>(null);

  const refresh = useCallback(async () => {
    const { data, error } = await supabase.rpc("staff_results", { p_tournament_id: tournamentId });
    const at = new Date();
    setNow(at);
    if (error) {
      setLoadError(tournamentErrorMessage(rpcErrorCode(error) || (error.code === "42501" ? "FORBIDDEN" : "")));
      return;
    }
    if (data == null) {
      setLoadError(tournamentErrorMessage("RESULTS_CLOSED"));
      return;
    }
    const parsed = staffResultsSchema.safeParse(data);
    if (!parsed.success) {
      setLoadError(tournamentErrorMessage(""));
      return;
    }
    setStaff(parsed.data);
    setLoadError(null);
    setRefreshedAt(at);
  }, [supabase, tournamentId]);

  useEffect(() => {
    const first = setTimeout(() => void refresh(), 0);
    const id = setInterval(() => {
      if (!document.hidden) void refresh();
    }, REFRESH_MS);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [refresh]);

  const teams = useMemo(() => new Map(snapshot.teams.map((t) => [t.teamId, t])), [snapshot]);
  const categoryLabel = useMemo(() => new Map(snapshot.categories.map((c) => [c.id, c.label])), [snapshot]);
  const workshopLabel = useMemo(() => new Map(snapshot.workshops.map((w) => [w.id, w.label])), [snapshot]);
  const teamLabel = (id: string) => {
    const t = teams.get(id);
    return t ? (t.number !== null ? `n° ${t.number} ${t.name}` : t.name) : "Équipe";
  };
  const inCategory = (categoryId: string) => category === "all" || category === categoryId;

  const entries = useMemo(
    () =>
      new Map<string, EntryMatch>(
        staff ? buildEntryMatches(snapshot, { staff, rules }).map((m) => [m.matchId, m]) : [],
      ),
    [snapshot, staff, rules],
  );
  const cells = useMemo(() => (staff ? tableCells(snapshot, staff, now) : []), [snapshot, staff, now]);
  const ties = useMemo(() => {
    if (!staff) return [];
    const standings = computeStandings({
      snapshot,
      results: staff.results,
      story: staff.story,
      teamStatus: staff.teamStatus,
      forfeitSince: staff.forfeitSince,
      draws: staff.draws,
      classicWorkshopIds: staff.classicWorkshopIds,
      tieBreakers: staff.tieBreakers,
      restPoints: REST_POINTS,
      now,
    });
    return tiedGroups(standings, staff.tieBreakers);
  }, [snapshot, staff, now]);

  const columns = tableColumns(snapshot, day);
  const t = now.getTime();
  const cur = currentRound(snapshot, now);
  // Créneau en cours ; sinon (pause, avant le début) le prochain tour du jour affiché.
  const liveKey = columns.find((c) => Date.parse(c.start) <= t && t < Date.parse(c.end))?.key ?? null;
  const currentKey = liveKey ?? (cur && cur.dayIndex === day ? `r${cur.round}` : null);
  const freeBreaks = snapshot.breaks.filter(
    (b) => b.dayIndex === day && b.kind === "rupture" && b.ruptureFormat === "free" && b.workshopId,
  );
  const dayCells = cells.filter((c) => c.dayIndex === day && inCategory(c.categoryId));
  const workshopIds = [
    ...new Set([...dayCells.map((c) => c.workshopId), ...freeBreaks.map((b) => b.workshopId as string)]),
  ].sort((a, b) => (workshopLabel.get(a) ?? "").localeCompare(workshopLabel.get(b) ?? "", "fr"));
  const cellsAt = (workshopId: string, col: TableColumn) =>
    dayCells.filter(
      (c) =>
        c.workshopId === workshopId &&
        (col.round !== null ? c.round === col.round : c.phase === "rupture" && c.breakIndex === col.breakIndex),
    );
  const counts = dayCells.reduce<Record<CellState, number>>((acc, c) => ({ ...acc, [c.state]: acc[c.state] + 1 }), {
    missing: 0,
    upcoming: 0,
    saved: 0,
    forfeit: 0,
    corrected: 0,
  });
  const toCheck = cells.filter((c) => c.check && inCategory(c.categoryId));

  const listedTeams = snapshot.teams.filter((tm) => staff?.teamStatus[tm.teamId] && inCategory(tm.categoryId));
  const storyDeadline = (() => {
    const b = snapshot.breaks.find((x) => x.kind === "story");
    if (!b) return null;
    if (b.minutes > 0 && b.end) return b.end;
    const ends = snapshot.timeline.filter((e) => e.dayIndex === b.dayIndex).map((e) => e.end);
    return ends.length ? ends.reduce((a, c) => (Date.parse(c) > Date.parse(a) ? c : a)) : null;
  })();

  const after = () => void refresh();
  const openMatch = open?.kind === "match" ? entries.get(open.matchId) : undefined;
  const openFree = open?.kind === "free" ? snapshot.breaks.find((b) => b.breakIndex === open.breakIndex) : undefined;
  const freeBreakId =
    open?.kind === "free" ? staff?.breaks.find((b) => b.breakIndex === open.breakIndex)?.breakId : undefined;

  const cellLabel = (c: TableCell) => {
    const m = entries.get(c.matchId);
    const ids = m ? m.teams.map((x) => x.teamId) : [];
    const short = ids
      .map((id) => {
        const tm = teams.get(id);
        return tm?.number != null ? String(tm.number) : (tm?.name ?? "?");
      })
      .join("–");
    return short;
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm">
          Catégorie
          <select
            className="min-h-11 rounded border border-muted bg-surface px-2 text-base"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="all">Toutes</option>
            {snapshot.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        {snapshot.days.length > 1 && (
          <nav aria-label="Jours" className="flex flex-wrap gap-2">
            {snapshot.days.map((d) => (
              <button
                key={d.dayIndex}
                type="button"
                aria-pressed={d.dayIndex === day}
                onClick={() => setDay(d.dayIndex)}
                className={`min-h-11 rounded border px-3 text-sm font-semibold ${
                  d.dayIndex === day ? "border-primary bg-primary text-on-primary" : "border-primary text-primary"
                }`}
              >
                {dayLabel.format(new Date(`${d.date}T00:00:00Z`))}
              </button>
            ))}
          </nav>
        )}
        <p role="status" className="ml-auto text-sm text-muted">
          {refreshedAt ? `Actualisé à ${hms.format(refreshedAt)} · toutes les 10 s` : "Chargement des résultats…"}
        </p>
      </div>

      {loadError && (
        <p role="alert" className="rounded border border-primary p-2 text-sm">
          {loadError}
        </p>
      )}
      {readOnly && (
        <p role="status" className="rounded border border-muted p-2 text-sm">
          Tournoi terminé : résultats en lecture seule ; le tirage au sort des égalités reste possible.
        </p>
      )}

      {staff && (
        <>
          <p className="text-sm">
            {counts.missing} manquant{counts.missing > 1 ? "s" : ""} · {counts.saved} saisi{counts.saved > 1 ? "s" : ""}{" "}
            · {counts.forfeit} forfait{counts.forfeit > 1 ? "s" : ""} · {counts.corrected} corrigé
            {counts.corrected > 1 ? "s" : ""} · {counts.upcoming} à venir
          </p>

          {toCheck.length > 0 && (
            <div role="alert" className="flex flex-col gap-2 rounded border-2 border-primary p-2 text-sm">
              <p>
                À vérifier : victoire par forfait d&apos;une équipe elle-même déclarée forfait (double forfait ?).
                Ouvrez la rencontre et cochez le forfait des deux équipes si besoin.
              </p>
              <div className="flex flex-wrap gap-2">
                {toCheck.map((c) => (
                  <button
                    key={c.matchId}
                    type="button"
                    onClick={() => setOpen({ kind: "match", matchId: c.matchId })}
                    className="min-h-11 rounded border border-primary px-3 text-primary"
                  >
                    {entries.get(c.matchId)?.slotLabel} · {workshopLabel.get(c.workshopId)} · {cellLabel(c)}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="overflow-x-auto rounded border border-muted">
            <table className="w-full border-collapse text-sm">
              <caption className="sr-only">Rencontres par atelier et par tour</caption>
              <thead>
                <tr>
                  <th scope="col" className="sticky left-0 bg-surface p-2 text-left">
                    Atelier
                  </th>
                  {columns.map((col) => (
                    <th
                      key={col.key}
                      scope="col"
                      aria-current={col.key === currentKey ? "time" : undefined}
                      className={`min-w-28 p-2 text-left ${col.key === currentKey ? "bg-primary text-on-primary" : ""}`}
                    >
                      {col.label}
                      <span className="block text-xs font-normal">
                        {hhmm.format(new Date(col.start))}
                        {col.key === currentKey ? (liveKey ? " · en cours" : " · prochain") : ""}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {workshopIds.map((w) => (
                  <tr key={w} className="border-t border-muted">
                    <th scope="row" className="sticky left-0 bg-surface p-2 text-left font-semibold">
                      {workshopLabel.get(w) ?? "Atelier"}
                    </th>
                    {columns.map((col) => {
                      const here = cellsAt(w, col);
                      const free = freeBreaks.find((b) => b.breakIndex === col.breakIndex && b.workshopId === w);
                      return (
                        <td key={col.key} className={`p-1 align-top ${col.key === currentKey ? "bg-primary/10" : ""}`}>
                          <div className="flex flex-col gap-1">
                            {here.map((c) => (
                              <button
                                key={c.matchId}
                                type="button"
                                onClick={() => setOpen({ kind: "match", matchId: c.matchId })}
                                aria-label={`${col.label} · ${workshopLabel.get(w)} · ${(entries.get(c.matchId)?.teams ?? []).map((x) => x.label).join(" contre ")} : ${STATE_LABELS[c.state]}`}
                                className={`min-h-11 rounded px-2 py-1 text-left ${STATE_CLASSES[c.state]} ${c.check ? "outline outline-2 outline-primary" : ""}`}
                              >
                                <span className="block">{cellLabel(c)}</span>
                                <span className="block text-xs">
                                  {c.check ? "⚠ à vérifier" : STATE_LABELS[c.state]}
                                  {c.forfeitTeamIds.length > 1 ? " ×2" : ""}
                                </span>
                              </button>
                            ))}
                            {free && !readOnly && (
                              <button
                                type="button"
                                onClick={() => setOpen({ kind: "free", breakIndex: free.breakIndex, workshopId: w })}
                                className="min-h-11 rounded border border-primary px-2 text-left text-primary"
                              >
                                + Ajouter un résultat
                              </button>
                            )}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted">
            Légende : manquant (créneau terminé, rien de saisi) · saisi ✓ · forfait (×2 : double forfait) · corrigé (au
            moins une correction) · à venir.
          </p>

          {ties.filter((g) => inCategory(g.categoryId)).length > 0 && (
            <section aria-label="Égalités à départager" className="flex flex-col gap-2">
              <h3 className="font-heading text-xl">Égalités à départager</h3>
              <p className="text-sm text-muted">
                Ces équipes restent à égalité au classement tant que le tirage au sort n&apos;est pas enregistré.
              </p>
              <div className="grid gap-2 md:grid-cols-2">
                {ties
                  .filter((g) => inCategory(g.categoryId))
                  .map((g) => (
                    <TieDraw
                      key={`${g.categoryId}-${g.rank}-${g.teamIds.join(",")}`}
                      tournamentId={tournamentId}
                      categoryId={g.categoryId}
                      categoryLabel={categoryLabel.get(g.categoryId) ?? ""}
                      rank={g.rank}
                      teams={g.teamIds.map((id) => ({ teamId: id, label: teamLabel(id) }))}
                      existingDraw={staff.draws[g.categoryId] ?? []}
                      setTieDraw={setTieDraw}
                      onSaved={after}
                    />
                  ))}
              </div>
            </section>
          )}

          {settings.storyChallenge && (
            <StoryPanel
              tournamentId={tournamentId}
              teams={listedTeams.map((tm) => ({
                teamId: tm.teamId,
                label: teamLabel(tm.teamId),
                categoryLabel: categoryLabel.get(tm.categoryId) ?? "",
              }))}
              story={Object.fromEntries(staff.story.map((s) => [s.teamId, s.fulfilled]))}
              rule={storyRule(snapshot.workshops, rules)}
              deadline={storyDeadline}
              readOnly={readOnly}
              saveStory={saveStoryResult}
              onSaved={after}
            />
          )}

          <TeamsPanel
            tournamentId={tournamentId}
            teams={listedTeams.map((tm) => ({
              teamId: tm.teamId,
              label: teamLabel(tm.teamId),
              categoryLabel: categoryLabel.get(tm.categoryId) ?? "",
              forfeit: staff.teamStatus[tm.teamId] === "forfeit",
              cardsLeft: staff.cardsLeft[tm.teamId] ?? [],
            }))}
            coachCards={settings.coachCards}
            readOnly={readOnly}
            declareDayForfeit={declareDayForfeit}
            onSaved={after}
          />
        </>
      )}

      {openMatch && staff && (
        <CorrectionDialog
          key={openMatch.matchId}
          match={openMatch}
          corrections={staff.corrections.filter((c) => c.matchId === openMatch.matchId)}
          tournamentId={tournamentId}
          settings={settings}
          now={now}
          readOnly={readOnly}
          saveAction={async (input) => {
            const r = await saveMatchResult(input);
            if (r.ok) void refresh();
            return r;
          }}
          onClose={() => setOpen(null)}
        />
      )}
      {open?.kind === "free" &&
        openFree &&
        staff &&
        (freeBreakId ? (
          <FreeMatchForm
            tournamentId={tournamentId}
            breakId={freeBreakId}
            workshopId={open.workshopId}
            title={`${openFree.label} · ${workshopLabel.get(open.workshopId) ?? ""}`}
            teams={snapshot.teams
              .filter(
                (tm) =>
                  inCategory(tm.categoryId) &&
                  (staff.teamStatus[tm.teamId] === "confirmed" || staff.teamStatus[tm.teamId] === "present"),
              )
              .map((tm) => ({
                teamId: tm.teamId,
                label: teamLabel(tm.teamId),
                categoryId: tm.categoryId,
                categoryLabel: categoryLabel.get(tm.categoryId) ?? "",
              }))}
            createFreeMatch={createFreeMatch}
            onCreated={async (matchId) => {
              await refresh();
              setOpen({ kind: "match", matchId });
            }}
            onClose={() => setOpen((o) => (o?.kind === "free" ? null : o))}
          />
        ) : (
          <p role="alert" className="text-sm">
            Bloc introuvable : rechargez la page.
          </p>
        ))}
    </div>
  );
}
