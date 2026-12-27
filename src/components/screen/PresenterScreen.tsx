"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { LiveClock } from "@/components/live/LiveClock";
import { usePublicRefreshMs } from "@/components/live/RefreshInterval";
import { useLiveFeed } from "@/components/live/useLiveFeed";
import { useFinals } from "@/components/finals/useFinals";
import { useLiveResults } from "@/components/results/useLiveResults";
import { ProgressBar } from "@/components/gamification/ProgressBar";
import { RowDecoration } from "@/components/gamification/RowDecoration";
import { useGamification } from "@/components/gamification/useGamification";
import { clockAt } from "@/domain/live/clock";
import { delayLabel } from "@/lib/live/display";
import { computeStandings, REST_POINTS } from "@/domain/ranking/standings";
import {
  finalPeriodJustEnded,
  finalsScreenView,
  nextEvent,
  podiumRows,
  RECENT_LIMIT,
  recentScreenResults,
  ROTATION_MS,
  SCREEN_ROWS_PER_PAGE,
  screenViews,
  type ScreenData,
} from "@/lib/live/screen-views";
import { LogoBand } from "@/components/theme/LogoBand";
import { BRAND } from "@/lib/brand/assets";
import type { StructureLogo } from "@/lib/brand/tournament-brand";
import { qualificationUnits } from "@/lib/finals/views";
import { shiftStandingsSnapshot } from "@/lib/results/public-standings";
import { categoryTags, snapshotPlayGroups, standingsGroups, standingsTables } from "@/lib/results/standings-tables";
import type { PublicResults } from "@/lib/results/schemas";
import { ChallengeAnimation } from "./ChallengeAnimation";
import { ScreenAnnouncement } from "./ScreenAnnouncement";
import { ScreenChallenges } from "./ScreenChallenges";
import { ScreenFinals } from "./ScreenFinals";
import { ScreenNext } from "./ScreenNext";
import { ScreenPodium } from "./ScreenPodium";
import { ScreenRecent } from "./ScreenRecent";
import { ScreenStandings } from "./ScreenStandings";
import { PeriodEndAlert, StationAlert, useStationSound } from "./StationAlert";
import { useChallengeAnimations } from "./useChallengeAnimations";

const parisDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" });
const longDate = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

type Result = PublicResults["results"][number];

/**
 * Écran géant public 16:9 (spec § 5.4) : bandeau (nom, chrono, retard du jour), vues
 * tournantes toutes les 15 s (classement paginé par groupe de rencontre, derniers résultats,
 * prochain évènement), annonce et podium pilotés par la table (`public_live.screen`),
 * alerte « Changement de station » à la fin de la phase de jeu (« Fin de la période » pour un créneau
 * de phase finale ; son optionnel), mode « Phase finale » (périodes en cours ou tableau).
 * Déroulé en temps réel (signal, relecture de secours toutes les 10 s) ; résultats
 * relus à chaque signal et toutes les 10 s ; classement calculé dans le navigateur.
 * Gamification (module 8 § 10) : barre d'avancement dans le bandeau, vue « Défis du tournoi », badges,
 * défis réussis ou trophées dans le classement, animation plein écran d'un défi réussi.
 * Aucune donnée de joueur·se ni motif de fermeture.
 */
export function PresenterScreen({
  slug,
  data,
  structure = null,
}: {
  slug: string;
  data: ScreenData;
  /** Logo de la structure organisatrice, au centre du bandeau compact. */
  structure?: StructureLogo | null;
}) {
  const refreshMs = usePublicRefreshMs();
  const feed = useLiveFeed(slug, { intervalMs: refreshMs, realtime: true });
  const { live, offsetMs } = feed;
  const res = useLiveResults(slug, refreshMs, live?.tournamentId ?? null);
  const { results, refreshedAt } = res;
  const finals = useFinals(slug, { signalOf: live?.tournamentId ?? null, intervalMs: refreshMs });
  const sound = useStationSound();
  // Résultats et déroulé déjà lus par l'écran : le hook ne relit que planning et gamification.
  const gamification = useGamification(slug, { results, live });

  // Horloge locale (chaque seconde) corrigée de l'écart avec le serveur.
  const [localNow, setLocalNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = setInterval(() => setLocalNow(Date.now()), 1_000);
    return () => clearInterval(tick);
  }, []);
  const now = new Date(localNow + offsetMs);

  const liveRead = live !== null || feed.stale;
  const standings = useMemo(() => {
    if (!results || !refreshedAt || !liveRead) return null;
    return computeStandings({
      snapshot: live ? shiftStandingsSnapshot(data.standings, live.delays) : data.standings,
      results: results.results,
      story: results.story,
      teamStatus: results.teamStatus,
      forfeitSince: results.forfeitSince,
      draws: results.draws,
      classicWorkshopIds: results.classicWorkshopIds,
      tieBreakers: results.tieBreakers,
      bonus: results.bonus,
      closedWorkshopIds: live?.closedWorkshopIds,
      restPoints: REST_POINTS,
      now: new Date(refreshedAt.getTime() + offsetMs),
    });
  }, [data.standings, results, refreshedAt, live, liveRead, offsetMs]);

  const categories = data.standings.categories;
  // Un tableau par groupe de rencontre (la catégorie pour un groupe seul), badge par ligne d'un groupe fusionné.
  const tables = useMemo(() => standingsTables(categories, standings ?? {}), [categories, standings]);
  const views = useMemo(
    () => screenViews({ groups: standingsGroups(categories), standings: standings ?? {}, rowsPerPage: SCREEN_ROWS_PER_PAGE }),
    [categories, standings],
  );

  // Phase finale : rien de qualifié (ou pas encore lue) → retour à la rotation ci-dessous.
  const finalsView = live && finals ? finalsScreenView(finals, live, data.standings.categories) : null;

  // Défilement : une vue toutes les 15 s, en mode « rotation » seulement.
  const mode = live?.screen.mode ?? "rotation";
  const rotating = mode === "rotation" || (mode === "finals" && !finalsView);
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (!rotating) return;
    const tick = setInterval(() => setStep((s) => s + 1), ROTATION_MS);
    return () => clearInterval(tick);
  }, [rotating]);
  const view = views[step % views.length];

  // Alerte de fin de jeu : plein écran pendant `playJustEnded`, un bip par créneau lancé.
  const finalEnded = live ? finalPeriodJustEnded(live.state, now) : false;
  const playJustEnded = (live ? clockAt(live.state, now).playJustEnded : false) || finalEnded;
  const alertKey = playJustEnded ? (live?.state.startedAt ?? null) : null;
  const { beep } = sound;
  const beeped = useRef<string | null>(null);
  useEffect(() => {
    if (alertKey === null || alertKey === beeped.current) return;
    beeped.current = alertKey;
    beep();
  }, [alertKey, beep]);

  // Animation d'un défi réussi : jamais pendant une alerte, une annonce ou le podium ; référence
  // prise une fois résultats, déroulé et gamification lus (R27).
  const blocked = playJustEnded || finalEnded || mode === "announcement" || mode === "podium";
  const animation = useChallengeAnimations(gamification.state, {
    now: localNow,
    blocked,
    ready: results !== null && live !== null && gamification.data !== null,
  });

  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement !== null);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const today = live
    ? data.days.find((d) => d.date === parisDate.format(new Date(live.serverNow)))?.dayIndex
    : undefined;
  const delay = live && today !== undefined ? delayLabel(live.delays, today) : null;
  const closedIds = live?.closedWorkshopIds ?? [];
  const workshops = new Map(data.workshops.map((w) => [w.id, w.label]));
  const teams = new Map(data.standings.teams.map((t) => [t.teamId, t]));
  const slots = new Map(
    data.timeline.map((e) => [
      e.round !== null ? `r${e.round}` : `b${e.breakIndex}`,
      { label: e.label, start: e.start },
    ]),
  );
  const slotOf = (r: Result) => slots.get(r.phase === "rotation" ? `r${r.round}` : `b${r.breakIndex}`);

  let content: ReactNode;
  if (live?.screen.mode === "announcement" && live.screen.announcement) {
    content = <ScreenAnnouncement text={live.screen.announcement} />;
  } else if (live?.screen.mode === "podium") {
    // Un podium par unité de qualification (groupe fusionné jusqu'à la fin, sinon catégorie).
    const groups = snapshotPlayGroups(categories, finals?.groups);
    content = (
      <ScreenPodium
        units={qualificationUnits(categories, groups)}
        podium={podiumRows(standings ?? {}, finals, results?.tieBreakers ?? [], groups)}
        tags={categoryTags(categories)}
      />
    );
  } else if (live?.screen.mode === "finals" && finals && finalsView) {
    content = (
      <ScreenFinals
        finals={finals}
        view={finalsView}
        slots={live.state.finalSlots}
        categories={categories}
        teamName={(id) => {
          if (!id) return null;
          const t = teams.get(id);
          if (!t) return "Équipe";
          return t.number !== null ? `n° ${t.number} ${t.name}` : t.name;
        }}
      />
    );
  } else if (view.kind === "standings") {
    const table = tables.find((t) => t.groupId === view.groupId);
    const rows = table?.rows ?? [];
    const start = (view.page - 1) * SCREEN_ROWS_PER_PAGE;
    content = (
      <ScreenStandings
        label={table?.label ?? ""}
        rows={rows.slice(start, start + SCREEN_ROWS_PER_PAGE)}
        page={view.page}
        pages={view.pages}
        showBonus={rows.some((r) => r.bonus > 0)}
        decorate={(teamId) => (
          <RowDecoration
            teamId={teamId}
            state={gamification.state}
            data={gamification.data}
            workshops={data.workshops}
            size="screen"
          />
        )}
      />
    );
  } else if (view.kind === "recent") {
    content = (
      <ScreenRecent
        results={
          results
            ? recentScreenResults({
                results: results.results,
                closedWorkshopIds: closedIds,
                slotStart: (r) => slotOf(r)?.start ?? "",
                limit: RECENT_LIMIT,
              })
            : null
        }
        closed={data.workshops.filter((w) => closedIds.includes(w.id)).map((w) => w.label)}
        teamName={(id) => {
          const t = teams.get(id);
          return t ? (t.number !== null ? `n° ${t.number} ${t.name}` : t.name) : "Équipe";
        }}
        workshopLabel={(id) => workshops.get(id) ?? "Atelier"}
        slotLabel={(r) => slotOf(r)?.label ?? ""}
      />
    );
  } else if (view.kind === "challenges") {
    content = (
      <ScreenChallenges
        collective={gamification.data?.trophies?.collective ?? gamification.state?.collective ?? null}
        played={gamification.state?.progress.played ?? 0}
      />
    );
  } else {
    const next = live
      ? nextEvent({ timeline: data.timeline, delays: live.delays, launched: live.launched, now })
      : nextEvent({ timeline: data.timeline, delays: [], launched: [], now });
    const day = next && next.dayIndex !== today ? data.days.find((d) => d.dayIndex === next.dayIndex) : undefined;
    content = <ScreenNext next={next} dateLabel={day ? longDate.format(new Date(`${day.date}T12:00:00Z`)) : null} />;
  }

  const discreet = "border-2 border-primary/30 px-3 py-1 text-base text-muted hover:border-primary hover:text-text";

  return (
    <div className="screen-fit fixed inset-0 z-50 flex flex-col overflow-hidden bg-paper text-text">
      <LogoBand structure={structure} compact />
      <header className="bg-wall grid grid-cols-[1fr_auto_1fr] items-center gap-8 border-b-8 border-secondary px-12 py-6 text-on-primary">
        <div className="flex min-w-0 items-center gap-6">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={BRAND.ufostreet.white} alt="UFOSTREET" className="h-20 w-auto shrink-0" />
          <h1 className="line-clamp-2 min-w-0 font-heading text-5xl font-normal break-words">{data.name}</h1>
        </div>
        <LiveClock live={live} offsetMs={offsetMs} snapshot={data} size="large" />
        <div className="flex items-center justify-end gap-8">
          {gamification.state && (
            <div className="w-96 min-w-0">
              <ProgressBar
                played={gamification.state.progress.played}
                planned={gamification.state.progress.planned}
                large
              />
            </div>
          )}
          {delay && (
            <p role="status" className="tag-tilt border-4 border-primary bg-secondary px-5 pt-3 pb-2 font-heading text-4xl text-on-secondary">
              {delay}
            </p>
          )}
        </div>
      </header>

      <main className="flex min-h-0 flex-1 flex-col px-16 py-8">
        {live || feed.stale ? content : <p className="m-auto text-5xl text-muted">Chargement…</p>}
      </main>

      <footer className="flex items-center justify-end gap-3 px-6 pb-3">
        {(feed.stale || res.stale) && (
          <p role="status" className="mr-auto text-base text-muted">
            Connexion perdue : nouvel essai en cours…
          </p>
        )}
        <button
          type="button"
          className={discreet}
          aria-pressed={sound.on}
          onClick={sound.on ? sound.disable : sound.enable}
        >
          {sound.on ? "Couper le son" : "Activer le son"}
        </button>
        {!fullscreen && (
          <button
            type="button"
            className={discreet}
            onClick={() => void document.documentElement.requestFullscreen?.().catch(() => {})}
          >
            Plein écran
          </button>
        )}
      </footer>

      {finalEnded ? <PeriodEndAlert /> : playJustEnded && <StationAlert />}
      {animation && (
        <ChallengeAnimation
          groups={animation}
          workshops={data.workshops}
          teams={data.standings.teams}
          beep={beep}
        />
      )}
    </div>
  );
}
