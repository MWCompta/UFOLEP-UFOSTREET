/**
 * Vues pures de l'instantané publié : grille globale, parcours d'équipe,
 * fiche d'atelier, repérage du pas en cours et libellé de version. Aucune
 * dépendance à React ni à Next ; aucune donnée de joueur·se.
 */
import type { RuptureFormat } from "@/domain/schedule/types";
import { timelineEntryTitle } from "./labels";
import { teamLabel, type PublishedSchedule } from "./published";

type Snapshot = PublishedSchedule["snapshot"];
type TimelineEntry = Snapshot["timeline"][number];
type SnapshotMatch = Snapshot["matches"][number];

export type Slot = {
  dayIndex: number;
  start: string;
  end: string;
  kind: "round" | "break";
  round: number | null;
  title: string;
};

export type ItineraryStep = {
  slot: Slot;
  status: "match" | "rest" | "break";
  workshopId: string | null;
  workshopLabel: string | null;
  locationLabel: string | null;
  opponents: string[];
  format: RuptureFormat | null;
  passage: { order: number; at: string | null } | null;
};

const orderedTimeline = (s: Snapshot): TimelineEntry[] =>
  [...s.timeline].sort((a, b) => a.dayIndex - b.dayIndex || a.start.localeCompare(b.start));

const slotOf = (e: TimelineEntry): Slot => ({
  dayIndex: e.dayIndex,
  start: e.start,
  end: e.end,
  kind: e.kind === "round" ? "round" : "break",
  round: e.round,
  title: timelineEntryTitle(e.kind, e.label),
});

const matchesOf = (s: Snapshot, e: TimelineEntry): SnapshotMatch[] =>
  s.matches.filter((m) =>
    e.round !== null
      ? m.phase === "rotation" && m.round === e.round
      : m.phase === "rupture" && m.breakIndex === e.breakIndex,
  );

const sortedTeams = (m: SnapshotMatch) => [...m.teams].sort((a, b) => a.position - b.position);

export function globalGrid(s: Snapshot, categoryId: string | null) {
  const timeline = orderedTimeline(s);
  const workshopOrder = new Map(s.workshops.map((w, i) => [w.id, i]));
  return {
    days: [...s.days]
      .sort((a, b) => a.dayIndex - b.dayIndex)
      .map((d) => {
        const entries = timeline.filter((e) => e.dayIndex === d.dayIndex);
        const used = new Set<string>();
        const rows = entries.map((e) => {
          const cells: Record<string, string[]> = {};
          if (e.round !== null) {
            for (const m of matchesOf(s, e)) {
              if (categoryId !== null && m.categoryId !== categoryId) continue;
              used.add(m.workshopId);
              (cells[m.workshopId] ??= []).push(...sortedTeams(m).map(teamLabel));
            }
          }
          return { slot: slotOf(e), cells };
        });
        const workshops = s.workshops
          .filter((w) => used.has(w.id))
          .sort((a, b) => (workshopOrder.get(a.id) ?? 0) - (workshopOrder.get(b.id) ?? 0))
          .map((w) => ({ id: w.id, label: w.label, locationLabel: w.locationLabel }));
        return { dayIndex: d.dayIndex, date: d.date, workshops, rows };
      }),
  };
}

export function teamItinerary(
  s: Snapshot,
  teamNumber: number,
): null | {
  team: { number: number; name: string; categoryLabel: string };
  steps: ItineraryStep[];
} {
  const team = s.teams.find((t) => t.number === teamNumber);
  if (!team) return null;
  const categoryLabel = s.categories.find((c) => c.id === team.categoryId)?.label ?? "";
  const workshop = (id: string | null) => s.workshops.find((w) => w.id === id);

  const steps = orderedTimeline(s).map((e): ItineraryStep => {
    const slot = slotOf(e);
    const base = {
      slot,
      workshopId: null,
      workshopLabel: null,
      locationLabel: null,
      opponents: [],
      format: null,
      passage: null,
    };
    const mine = matchesOf(s, e).find((m) => m.teams.some((t) => t.teamId === team.teamId));
    const fromMatch = (m: SnapshotMatch) => ({
      workshopId: m.workshopId,
      workshopLabel: m.workshopLabel,
      locationLabel: m.locationLabel,
    });

    if (e.round !== null) {
      if (!mine) return { ...base, status: "rest" };
      return {
        ...base,
        status: "match",
        ...fromMatch(mine),
        opponents: sortedTeams(mine)
          .filter((t) => t.teamId !== team.teamId)
          .map(teamLabel),
      };
    }

    const brk = s.breaks.find((b) => b.breakIndex === e.breakIndex);
    if (e.kind !== "rupture" || !brk?.ruptureFormat || brk.ruptureFormat === "free")
      return { ...base, status: "break" };

    const format = brk.ruptureFormat;
    if (format === "together") {
      const day = s.days.find((d) => d.dayIndex === e.dayIndex);
      if (day?.categoryIds && !day.categoryIds.includes(team.categoryId)) return { ...base, status: "break" };
      const w = workshop(brk.workshopId);
      return {
        ...base,
        status: "match",
        format,
        workshopId: brk.workshopId,
        workshopLabel: w?.label ?? null,
        locationLabel: w?.locationLabel ?? null,
      };
    }
    if (!mine) return { ...base, status: "rest", format };
    const me = mine.teams.find((t) => t.teamId === team.teamId)!;
    return {
      ...base,
      status: "match",
      format,
      ...fromMatch(mine),
      opponents:
        format === "duels"
          ? sortedTeams(mine)
              .filter((t) => t.teamId !== team.teamId)
              .map(teamLabel)
          : [],
      passage: format === "passages" ? { order: me.position, at: me.plannedAt } : null,
    };
  });

  return { team: { number: teamNumber, name: team.name, categoryLabel }, steps };
}

/** Rupture accueillie par l'atelier à ce créneau (aucune rencontre préparée : « toutes ensemble » ou libre). */
const hostedRupture = (s: Snapshot, e: TimelineEntry, workshopId: string) =>
  e.breakIndex === null
    ? undefined
    : s.breaks.find((b) => b.breakIndex === e.breakIndex && b.kind === "rupture" && b.workshopId === workshopId);

const RUPTURE_NOTES: Partial<Record<RuptureFormat, string>> = {
  together: "Toutes les équipes",
  free: "Créneau libre",
};

/** Ateliers qui ont une fiche : au moins une rencontre ou une rupture accueillie. */
export function workshopsWithSheet(s: Snapshot): Snapshot["workshops"] {
  const used = new Set(s.matches.map((m) => m.workshopId));
  for (const b of s.breaks) if (b.kind === "rupture" && b.workshopId) used.add(b.workshopId);
  return s.workshops.filter((w) => used.has(w.id));
}

export function workshopSheet(
  s: Snapshot,
  workshopId: string,
): null | {
  workshop: { id: string; label: string; locationLabel: string };
  steps: {
    slot: Slot;
    matches: { teams: string[]; plannedAt: (string | null)[] }[];
    /** Rupture sans rencontre préparée accueillie par l'atelier (« Toutes les équipes », « Créneau libre »). */
    note: string | null;
  }[];
} {
  const workshop = workshopsWithSheet(s).find((w) => w.id === workshopId);
  if (!workshop) return null;
  return {
    workshop: { id: workshop.id, label: workshop.label, locationLabel: workshop.locationLabel },
    steps: orderedTimeline(s).map((e) => {
      const matches = matchesOf(s, e)
        .filter((m) => m.workshopId === workshopId)
        .map((m) => ({ teams: sortedTeams(m).map(teamLabel), plannedAt: sortedTeams(m).map((t) => t.plannedAt) }));
      const brk = matches.length === 0 ? hostedRupture(s, e, workshopId) : undefined;
      return { slot: slotOf(e), matches, note: (brk?.ruptureFormat && RUPTURE_NOTES[brk.ruptureFormat]) || null };
    }),
  };
}

/** Jour (AAAA-MM-JJ) de l'instant donné, en heure de Paris. */
function parisDay(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

/** Premier pas non terminé, aujourd'hui ou plus tard ; null après le dernier. */
export function nextStepIndex(steps: { slot: Slot }[], now: Date): number | null {
  const today = parisDay(now);
  const i = steps.findIndex(
    (st) => new Date(st.slot.end).getTime() > now.getTime() && st.slot.end.slice(0, 10) >= today,
  );
  return i === -1 ? null : i;
}

export function versionLabel(version: number | null, publishedAt: string | null): string {
  if (version === null || publishedAt === null) return "BROUILLON";
  const parts = new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Europe/Paris",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(publishedAt));
  const p = (t: string) => parts.find((x) => x.type === t)?.value ?? "";
  return `Planning version ${version} du ${p("day")}/${p("month")}/${p("year")} ${p("hour")}:${p("minute")}`;
}
