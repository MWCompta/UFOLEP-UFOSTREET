"use client";

import { useMemo, useState } from "react";
import { declareDayForfeit, saveMatchResult } from "@/app/(tournoi)/staff/saisie/actions";
import { createFreeMatch, saveStoryResult, setTieDraw } from "@/app/(tournoi)/staff/table/actions";
import { FinalsPanel } from "@/components/finals/FinalsPanel";
import { inputClass } from "@/components/ui/Field";
import { useFinalsFeed } from "@/components/finals/useFinals";
import { LivePanel } from "@/components/live/LivePanel";
import { useLiveFeed } from "@/components/live/useLiveFeed";
import { shiftSnapshot } from "@/domain/live/shift";
import { currentRound } from "@/domain/ranking/deadlines";
import { computeStandings, REST_POINTS } from "@/domain/ranking/standings";
import type { PublishedSnapshot } from "@/domain/schedule/snapshot";
import type { ScoringRule } from "@/domain/scoring/rules";
import type { FinalsConfig } from "@/domain/tournament/finals";
import { buildEntryMatches, type EntryMatch } from "@/lib/results/entries";
import { categoryTags, standingsGroups } from "@/lib/results/standings-tables";
import {
  settledGroups,
  storyRule,
  tableCells,
  tableColumns,
  tiedGroups,
  type CellState,
  type TableCell,
} from "@/lib/results/table";
import { CorrectionDialog } from "./CorrectionDialog";
import { FreeMatchForm } from "./FreeMatchForm";
import { ScoreGrid, type FreeSlot } from "./ScoreGrid";
import { StoryPanel } from "./StoryPanel";
import { TeamsPanel } from "./TeamsPanel";
import { ClearDraw, TieDraw } from "./TieDraw";
import { REFRESH_MS, useStaffResults } from "./useStaffResults";

export type ScoreTableProps = {
  tournamentId: string;
  /** Adresse publique du tournoi (lecture de `public_live`). */
  slug: string;
  snapshot: PublishedSnapshot;
  settings: { forfeitPoints: number; forfeitScore: number; coachCards: boolean; storyChallenge: boolean };
  rules: Record<string, ScoringRule | null>;
  /** Tournoi terminé : consultation et tirage au sort seulement. */
  readOnly: boolean;
  /** Phase finale du tournoi (format, règle d'égalité) ; null si illisible (le bloc « Phase finale » le signale). */
  finals: FinalsConfig | null;
};

const hms = new Intl.DateTimeFormat("fr-FR", { timeStyle: "medium", timeZone: "Europe/Paris" });
const parisDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" });
const dayLabel = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

type Open = { kind: "match"; matchId: string } | ({ kind: "free" } & FreeSlot) | null;

/** Jour affiché par défaut : le premier dont le déroulé n'est pas terminé, sinon le dernier. */
function defaultDay(snapshot: PublishedSnapshot, now: Date): number {
  const t = now.getTime();
  const days = snapshot.days.map((d) => d.dayIndex);
  const open = days.find((d) => snapshot.timeline.some((e) => e.dayIndex === d && Date.parse(e.end) > t));
  return open ?? days[days.length - 1] ?? 0;
}

/**
 * Table de marque : grille ateliers × tours du jour (états des rencontres), saisie
 * et correction, forfaits de journée, 11 Story, cartes restantes et tirages au sort.
 * Les résultats et le déroulé en direct sont lus dans le navigateur (`useStaffResults`,
 * `useLiveFeed` : signal temps réel, sinon toutes les 10 s) ; le classement (égalités
 * à départager) est calculé ici. Horaires, délais et repos suivent le planning décalé
 * du retard du jour, à l'heure du serveur ; les ateliers fermés ne comptent pas.
 */
export function ScoreTable(props: ScoreTableProps) {
  const { tournamentId, slug, snapshot: published, settings, readOnly } = props;
  const rules = useMemo(() => new Map(Object.entries(props.rules)), [props.rules]);
  const staffResults = useStaffResults(tournamentId, { realtime: true });
  const { staff, error: loadError, now: readAt, refreshedAt, refresh } = staffResults;
  const feed = useLiveFeed(slug, { intervalMs: REFRESH_MS, realtime: true });
  const { live, offsetMs } = feed;
  const finalsFeed = useFinalsFeed(slug, { signalOf: tournamentId, intervalMs: REFRESH_MS });
  // Déroulé lu au moins une fois (ou illisible) : avant, retards et fermetures sont inconnus.
  const liveRead = live !== null || feed.stale;
  // Heure du serveur à la dernière lecture des résultats (horloge locale corrigée de l'écart).
  const now = useMemo(() => new Date(readAt.getTime() + offsetMs), [readAt, offsetMs]);
  const delays = live?.delays;
  const snapshot = useMemo(() => (delays ? shiftSnapshot(published, delays) : published), [published, delays]);
  const closedWorkshopIds = live?.closedWorkshopIds;
  const [category, setCategory] = useState("all");
  // Jour choisi par la table ; sinon le jour en cours, qui suit l'heure.
  const [pickedDay, setPickedDay] = useState<number | null>(null);
  const [open, setOpen] = useState<Open>(null);
  const day = pickedDay ?? defaultDay(snapshot, now);
  const today = snapshot.days.find((d) => d.date === parisDate.format(now))?.dayIndex ?? null;

  const teams = useMemo(() => new Map(snapshot.teams.map((t) => [t.teamId, t])), [snapshot]);
  const categoryLabel = useMemo(() => new Map(snapshot.categories.map((c) => [c.id, c.label])), [snapshot]);
  // Groupes de rencontre : nom (la catégorie pour un groupe seul, « Mixte + Féminine » sinon), groupe de
  // chaque catégorie, badges des catégories d'un groupe fusionné.
  const groups = useMemo(() => standingsGroups(snapshot.categories), [snapshot]);
  const groupName = useMemo(() => new Map(groups.map((g) => [g.id, g.label])), [groups]);
  const merged = useMemo(() => new Set(groups.filter((g) => g.categoryIds.length > 1).map((g) => g.id)), [groups]);
  const tags = useMemo(() => categoryTags(snapshot.categories), [snapshot]);
  const groupOfCategory = useMemo(() => new Map(snapshot.categories.map((c) => [c.id, c.groupId])), [snapshot]);
  const workshopLabel = useMemo(() => new Map(snapshot.workshops.map((w) => [w.id, w.label])), [snapshot]);
  const teamLabel = (id: string) => {
    const t = teams.get(id);
    return t ? (t.number !== null ? `n° ${t.number} ${t.name}` : t.name) : "Équipe";
  };
  const inCategory = (categoryId: string) => category === "all" || category === categoryId;
  // Rencontres, égalités et tirages sont ceux d'un groupe : le filtre garde le groupe de la catégorie choisie.
  const inGroup = (groupId: string) => category === "all" || (groupOfCategory.get(category) ?? category) === groupId;
  const groupOf = (categoryId: string) => groupOfCategory.get(categoryId) ?? categoryId;

  const entries = useMemo(
    () =>
      new Map<string, EntryMatch>(
        staff ? buildEntryMatches(snapshot, { staff, rules }).map((m) => [m.matchId, m]) : [],
      ),
    [snapshot, staff, rules],
  );
  const cells = useMemo(() => (staff ? tableCells(snapshot, staff, now) : []), [snapshot, staff, now]);
  // Classement préliminaire (égalités à départager, qualification de la phase finale).
  const standings = useMemo(() => {
    if (!staff || !liveRead) return null;
    return computeStandings({
      snapshot,
      results: staff.results,
      story: staff.story,
      teamStatus: staff.teamStatus,
      forfeitSince: staff.forfeitSince,
      draws: staff.draws,
      classicWorkshopIds: staff.classicWorkshopIds,
      tieBreakers: staff.tieBreakers,
      bonus: staff.bonus,
      closedWorkshopIds,
      restPoints: REST_POINTS,
      now,
    });
  }, [snapshot, staff, closedWorkshopIds, liveRead, now]);
  const ties = useMemo(
    () => (staff && standings ? tiedGroups(standings, staff.tieBreakers) : []),
    [staff, standings],
  );
  // Tirage seulement quand l'égalité ne peut plus bouger : catégorie entièrement saisie, ou tournoi terminé.
  const settled = useMemo(
    () => (liveRead ? settledGroups(cells, closedWorkshopIds) : new Set<string>()),
    [cells, closedWorkshopIds, liveRead],
  );
  const drawable = (groupId: string) => readOnly || settled.has(groupId);
  // Rencontres préliminaires encore à saisir par catégorie (ce qui manque pour qualifier).
  const openMatches = useMemo(() => {
    const open = new Map<string, number>();
    for (const c of cells)
      if (
        (c.state === "missing" || c.state === "ongoing" || c.state === "upcoming") &&
        !closedWorkshopIds?.includes(c.workshopId)
      )
        open.set(c.groupId, (open.get(c.groupId) ?? 0) + 1);
    return open;
  }, [cells, closedWorkshopIds]);

  const columns = tableColumns(snapshot, day);
  const t = now.getTime();
  const liveKey = columns.find((c) => Date.parse(c.start) <= t && t < Date.parse(c.end))?.key ?? null;
  const cur = currentRound(snapshot, now);
  // « prochain » : seulement le jour même (pause, avant le premier tour).
  const highlight = liveKey
    ? { key: liveKey, label: "en cours" }
    : cur && cur.dayIndex === day && day === today
      ? { key: `r${cur.round}`, label: "prochain" }
      : null;
  const freeSlots: FreeSlot[] = snapshot.breaks
    .filter((b) => b.dayIndex === day && b.kind === "rupture" && b.ruptureFormat === "free" && b.workshopId)
    .map((b) => ({ breakIndex: b.breakIndex, workshopId: b.workshopId as string }));
  const dayCells = cells.filter((c) => c.dayIndex === day && inGroup(c.groupId));
  const rows = [...new Set([...dayCells.map((c) => c.workshopId), ...freeSlots.map((f) => f.workshopId)])]
    .map((id) => ({
      workshopId: id,
      label: workshopLabel.get(id) ?? "Atelier",
      closed: closedWorkshopIds?.includes(id) ?? false,
    }))
    .sort((a, b) => a.label.localeCompare(b.label, "fr"));
  // Rencontres d'un atelier fermé : neutralisées, hors du décompte.
  const counts = dayCells
    .filter((c) => !closedWorkshopIds?.includes(c.workshopId))
    .reduce<Record<CellState, number>>((acc, c) => ({ ...acc, [c.state]: acc[c.state] + 1 }), {
      missing: 0,
      ongoing: 0,
      upcoming: 0,
      saved: 0,
      forfeit: 0,
      corrected: 0,
    });
  const toCheck = cells.filter(
    (c) => c.check && inGroup(c.groupId) && !closedWorkshopIds?.includes(c.workshopId),
  );
  const visibleTies = ties.filter((g) => inGroup(g.groupId));
  const draws = Object.entries(staff?.draws ?? {}).filter(([id, ids]) => ids.length > 0 && inGroup(id));
  // Équipe d'une égalité ou d'un tirage : badge de sa catégorie dans un groupe fusionné.
  const tieTeam = (id: string) => {
    const tag = tags.get(teams.get(id)?.categoryId ?? "");
    return { teamId: id, label: teamLabel(id), category: tag ?? null };
  };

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

  const matchTeams = (c: TableCell) => entries.get(c.matchId)?.teams.map((x) => x.teamId) ?? [];
  const shortLabel = (c: TableCell) =>
    matchTeams(c)
      .map((id) => {
        const tm = teams.get(id);
        return tm?.number != null ? String(tm.number) : (tm?.name ?? "?");
      })
      .join("–");
  const longLabel = (c: TableCell) => matchTeams(c).map(teamLabel).join(" contre ");

  return (
    <div className="flex flex-col gap-4">
      <LivePanel
        tournamentId={tournamentId}
        slug={slug}
        snapshot={published}
        shifted={snapshot}
        live={live}
        offsetMs={offsetMs}
        now={now}
        refresh={feed.refresh}
        readOnly={readOnly}
        finals={finalsFeed.finals}
        refreshFinals={finalsFeed.refresh}
        teamLabel={teamLabel}
        categoryLabel={(id) =>
          categoryLabel.get(id) ?? finalsFeed.finals?.categories.find((c) => c.categoryId === id)?.label ?? groupName.get(id) ?? ""
        }
      />
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex min-w-0 flex-col gap-1.5 font-heading text-lg leading-tight tracking-wide">
          Catégorie
          <select
            className={`${inputClass} font-body sm:w-auto`}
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
                onClick={() => setPickedDay(d.dayIndex)}
                className={`min-h-11 border-2 border-primary px-3 pt-1.5 pb-1 font-heading text-lg leading-none focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                  d.dayIndex === day ? "bg-primary text-secondary" : "bg-background text-text"
                }`}
              >
                {dayLabel.format(new Date(`${d.date}T00:00:00Z`))}
              </button>
            ))}
          </nav>
        )}
        <p role="status" className="text-sm text-muted sm:ml-auto">
          {refreshedAt ? `Actualisé à ${hms.format(refreshedAt)} · toutes les 10 s` : "Chargement des résultats…"}
        </p>
      </div>

      {loadError && (
        <p role="alert" className="border-2 border-l-8 border-accent bg-background px-4 py-3 text-sm font-semibold">
          {loadError}
        </p>
      )}
      {readOnly && (
        <p role="status" className="border-2 border-l-8 border-primary border-l-secondary bg-background px-4 py-3 text-sm">
          Tournoi terminé : résultats en lecture seule ; le tirage au sort des égalités reste possible.
        </p>
      )}

      {staff && (
        <>
          <p className="border-2 border-primary bg-background px-3 py-2 text-sm font-semibold">
            {counts.missing} manquant{counts.missing > 1 ? "s" : ""} · {counts.ongoing} en cours · {counts.saved} saisi
            {counts.saved > 1 ? "s" : ""} · {counts.forfeit} forfait{counts.forfeit > 1 ? "s" : ""} · {counts.corrected}{" "}
            corrigé{counts.corrected > 1 ? "s" : ""} · {counts.upcoming} à venir
          </p>

          {toCheck.length > 0 && (
            <div role="alert" className="flex flex-col gap-3 border-2 border-l-8 border-accent bg-background p-3 text-sm">
              <p>
                À vérifier : forfait à contrôler (victoire par forfait d&apos;une équipe elle-même forfait, ou équipe
                déclarée forfait pendant la rencontre). Ouvrez la rencontre et cochez le forfait des équipes concernées
                si besoin.
              </p>
              <div className="flex flex-wrap gap-2">
                {toCheck.map((c) => (
                  <button
                    key={c.matchId}
                    type="button"
                    onClick={() => setOpen({ kind: "match", matchId: c.matchId })}
                    className="min-h-11 border-2 border-primary bg-background px-3 text-left font-semibold sticker focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    {entries.get(c.matchId)?.slotLabel} · {workshopLabel.get(c.workshopId)} · {shortLabel(c)}
                  </button>
                ))}
              </div>
            </div>
          )}

          <ScoreGrid
            columns={columns}
            rows={rows}
            cells={dayCells}
            highlight={highlight}
            freeSlots={freeSlots}
            readOnly={readOnly}
            shortLabel={shortLabel}
            longLabel={longLabel}
            onOpen={(matchId) => setOpen({ kind: "match", matchId })}
            onAddFree={(slot) => setOpen({ kind: "free", ...slot })}
          />

          {(visibleTies.length > 0 || draws.length > 0) && (
            <section aria-label="Égalités" className="panel flex min-w-0 flex-col gap-3 p-4">
              <h3 className="font-heading text-3xl leading-none">Égalités et tirages au sort</h3>
              <p className="text-sm text-muted">
                Les équipes à égalité gardent le même rang tant que le tirage n&apos;est pas enregistré. Le tirage
                s&apos;ouvre quand toutes les rencontres {merged.size > 0 ? "de la catégorie ou du groupe" : "de la catégorie"}{" "}
                sont saisies (ou le tournoi terminé) : un ordre enregistré départage aussi les égalités suivantes entre
                ces équipes.
              </p>
              {visibleTies.length > 0 && (
                <div className="grid gap-2 md:grid-cols-2">
                  {visibleTies.map((g) =>
                    drawable(g.groupId) ? (
                      <TieDraw
                        key={`${g.groupId}-${g.rank}-${g.teamIds.join(",")}`}
                        tournamentId={tournamentId}
                        groupId={g.groupId}
                        groupLabel={groupName.get(g.groupId) ?? ""}
                        rank={g.rank}
                        teams={g.teamIds.map(tieTeam)}
                        existingDraw={staff.draws[g.groupId] ?? []}
                        setTieDraw={setTieDraw}
                        onSaved={after}
                      />
                    ) : (
                      <p
                        key={`${g.groupId}-${g.rank}-${g.teamIds.join(",")}`}
                        className="border-2 border-dashed border-primary bg-paper p-3 text-sm"
                      >
                        {groupName.get(g.groupId)} · {g.rank === 1 ? "1re" : `${g.rank}e`} place à égalité
                        provisoire : {g.teamIds.map(teamLabel).join(", ")}. Tirage possible une fois{" "}
                        {merged.has(g.groupId) ? "le groupe entièrement saisi" : "la catégorie entièrement saisie"}.
                      </p>
                    ),
                  )}
                </div>
              )}
              {draws.length > 0 && (
                <ul className="flex flex-col gap-1" aria-label="Tirages enregistrés">
                  {draws.map(([groupId, ids]) => (
                    <ClearDraw
                      key={`${groupId}-${ids.join(",")}`}
                      tournamentId={tournamentId}
                      groupId={groupId}
                      groupLabel={`Tirage enregistré, ${groupName.get(groupId) ?? ""}`}
                      teamLabels={ids.map(teamLabel)}
                      setTieDraw={setTieDraw}
                      onSaved={after}
                    />
                  ))}
                </ul>
              )}
            </section>
          )}

          <FinalsPanel
            tournamentId={tournamentId}
            finals={finalsFeed.finals}
            loaded={finalsFeed.loaded}
            config={props.finals}
            categories={snapshot.categories}
            categoryFilter={category}
            standings={standings}
            ties={ties}
            settled={settled}
            openMatches={openMatches}
            teamLabel={teamLabel}
            workshops={snapshot.workshops.map((w) => ({ id: w.id, label: w.label }))}
            readOnly={readOnly}
            refresh={finalsFeed.refresh}
          />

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

      {open?.kind === "match" && staff && !openMatch && (
        <p role="alert" className="border-2 border-l-8 border-accent bg-background px-4 py-3 text-sm font-semibold">
          Rencontre introuvable dans les résultats lus
          {loadError ? ` (${loadError})` : " : actualisation en cours"}.{" "}
          <button type="button" onClick={after} className="min-h-11 px-1 font-semibold underline">
            Actualiser
          </button>{" "}
          <button type="button" onClick={() => setOpen(null)} className="min-h-11 px-1 font-semibold underline">
            Fermer
          </button>
        </p>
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
                  inGroup(groupOf(tm.categoryId)) &&
                  (staff.teamStatus[tm.teamId] === "confirmed" || staff.teamStatus[tm.teamId] === "present"),
              )
              .map((tm) => ({
                teamId: tm.teamId,
                label: teamLabel(tm.teamId),
                groupId: groupOf(tm.categoryId),
                groupLabel: groupName.get(groupOf(tm.categoryId)) ?? "",
                category: tags.get(tm.categoryId) ?? null,
              }))}
            byGroup={merged.size > 0}
            createFreeMatch={createFreeMatch}
            onCreated={async (matchId) => {
              await refresh();
              setOpen({ kind: "match", matchId });
            }}
            onClose={() => setOpen((o) => (o?.kind === "free" ? null : o))}
          />
        ) : (
          <p role="alert" className="border-2 border-l-8 border-accent bg-background px-4 py-3 text-sm font-semibold">
            Bloc introuvable : rechargez la page.
          </p>
        ))}
    </div>
  );
}
