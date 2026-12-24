/**
 * Vue de l'onglet « Statistiques » du chargé et du Bilan PDF (spec module 6b § 6.2 à § 6.6) :
 * participation complète, podiums et statistiques sportives, organisation (durées des journées
 * mesurées sur le journal du chrono), audience. Fonction pure ; textes prêts à afficher, partagés
 * par la page et le PDF. Des totaux seulement : aucune donnée de joueur·se.
 */
import type { ClosureUnit } from "@/lib/closure/results";
import { dayTitle } from "@/lib/pdf/common";
import { AFFILIATION_LABELS } from "@/lib/registration/forms";
import type { ClosureSnapshot } from "@/lib/closure/results";
import { cumulatedGap, dayTimings, type DayTiming, type LiveEvent } from "./organisation";
import { publicStatsView, type PublicStatsCategory, type PublicStatsView } from "./public-view";
import { AGE_YEAR_KEYS, type OrganisationStats, type PageViews, type ParticipationStats } from "./schemas";
import type { SportStats } from "./sport";

export type ManagerStatsInput = {
  participation: ParticipationStats;
  /** null : statistiques sportives indisponibles (aucun planning publié, lecture en erreur). */
  sport: SportStats | null;
  /** Unités de classement de la clôture (podiums), vides sans statistiques sportives. */
  podiums: Pick<ClosureUnit, "id" | "label" | "complete" | "podium">[];
  organisation: OrganisationStats;
  /**
   * Durées des journées (`dayTimings`) avec la date de chaque journée (planning publié) ; vide sans
   * planning publié, null si le planning n'a pas pu être lu.
   */
  days: (DayTiming & { date?: string })[] | null;
  views: PageViews;
  /** Catégories du tournoi, dans l'ordre (badges d'un groupe qui en mêle plusieurs). */
  categories: PublicStatsCategory[];
};

export type Figure = { label: string; value: string };
export type Bar = { label: string; value: number };

export type ManagerPodium = {
  unitId: string;
  label: string;
  complete: boolean;
  rows: { place: string; team: string; points: string }[];
};

export type ManagerDay = {
  dayIndex: number;
  label: string;
  planned: string;
  /** Durée réelle, ou « non disponible » (journée sans action dans le journal). */
  actual: string;
  start: string;
  end: string;
  gap: string;
  paused: string;
  manualDelays: string;
  measured: boolean;
};

export type ManagerStatsView = {
  participation: {
    teams: Figure[];
    players: Figure[];
    /** « Licences + UFOPASS : N / 250 » (TIPO exclu). */
    threshold: string;
    byCategory: { label: string; teams: number; players: number }[];
    averageAge: string;
    ageByYear: Bar[];
    ageBands: { label: string; total: number; affiliation: Bar[] }[];
    gender: Bar[];
    mixedTeams: string;
    geography: Bar[];
    affiliation: Bar[];
    topCities: Bar[];
    organizations: Bar[];
    image: Figure[];
  };
  sport: (Omit<PublicStatsView, "participation"> & { podiums: ManagerPodium[] }) | null;
  organisation: {
    /** null : planning illisible, durées impossibles à calculer. */
    days: ManagerDay[] | null;
    cumulatedGap: string;
    corrections: Figure[];
    staff: string;
    resultsByWorkshop: Figure[];
  };
  audience: { total: number; days: Bar[] };
};

export const NOT_AVAILABLE = "non disponible";
/** Tableau des journées quand le planning n'a pas pu être lu. */
export const DAYS_LOAD_ERROR =
  "Les durées des journées ne peuvent pas être chargées pour le moment. Réessayez plus tard.";
/** Note sous le tableau des journées. */
export const PLANNED_DURATION_NOTE =
  "La durée prévue ne compte que le planning publié : une phase finale sans créneau prévu au planning allonge l'écart.";

const MINUS = "−";
const num = (n: number) => n.toLocaleString("fr-FR");
const percent = (rate: number | null) => (rate === null ? "—" : `${Math.round(rate * 100)} %`);

/** « 45 min », « 3 h 05 ». */
function duration(minutes: number): string {
  const m = Math.abs(Math.round(minutes));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`;
}

/** « +12 min », « −1 h 05 », « 0 min ». */
function signedDuration(minutes: number): string {
  const sign = minutes > 0 ? "+" : minutes < 0 ? MINUS : "";
  return `${sign}${duration(minutes)}`;
}

const parisTime = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
const dayLabel = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

const AGE_YEAR_LABELS: Record<(typeof AGE_YEAR_KEYS)[number], string> = {
  lt11: "Moins de 11 ans",
  "11": "11 ans",
  "12": "12 ans",
  "13": "13 ans",
  "14": "14 ans",
  "15": "15 ans",
  "16": "16 ans",
  "17": "17 ans",
  gt17: "Plus de 17 ans",
};

const AFFILIATION_ORDER = ["licence", "ufopass", "tipo", "none"] as const;
const affiliationBars = (c: Record<(typeof AFFILIATION_ORDER)[number], number>): Bar[] =>
  AFFILIATION_ORDER.map((a) => ({ label: AFFILIATION_LABELS[a], value: c[a] }));

function participationView(p: ParticipationStats): ManagerStatsView["participation"] {
  return {
    teams: [
      { label: "Inscrites", value: num(p.teams.registered) },
      { label: "Confirmées", value: num(p.teams.confirmed) },
      { label: "Présentes", value: num(p.teams.present) },
      { label: "Forfaits", value: num(p.teams.forfeit) },
      { label: "En liste d'attente", value: num(p.teams.waitlisted) },
      { label: "Inscrites en ligne", value: num(p.teams.online) },
      { label: "Inscrites sur place", value: num(p.teams.onsite) },
      { label: "Taux de présence", value: percent(p.presenceRate) },
    ],
    players: [
      { label: "Participant·es", value: num(p.players.participants) },
      { label: "Présent·es", value: num(p.players.present) },
      { label: "Forfaits", value: num(p.players.forfeit) },
      { label: "Inscrit·es", value: num(p.players.registered) },
      { label: "En liste d'attente", value: num(p.players.waitlisted) },
    ],
    threshold: `Licences + UFOPASS : ${num(p.threshold.count)} / ${num(p.threshold.target)}`,
    byCategory: p.byCategory.map((c) => ({ label: c.label, teams: c.teams, players: c.players })),
    averageAge:
      p.age.average === null ? "—" : `${p.age.average.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} ans`,
    ageByYear: AGE_YEAR_KEYS.map((k) => ({ label: AGE_YEAR_LABELS[k], value: p.age.byYear[k] })),
    ageBands: p.age.bands.map((b) => ({
      label: `${b.band.replace("-", "–")} ans`,
      total: b.total,
      affiliation: affiliationBars(b),
    })),
    gender: [
      { label: "Filles", value: p.gender.F },
      { label: "Garçons", value: p.gender.M },
      { label: "Autre", value: p.gender.X },
      { label: "Non renseigné", value: p.gender.unknown },
    ],
    mixedTeams: `${num(p.mixedTeams.mixed)} / ${num(p.mixedTeams.total)}`,
    geography: [
      { label: "QPV", value: p.geography.qpv },
      { label: "FRR", value: p.geography.frr },
      { label: "Ni QPV ni FRR", value: p.geography.neither },
      { label: "Inconnu", value: p.geography.unknown },
    ],
    affiliation: affiliationBars(p.affiliation),
    topCities: p.topCities.map((c) => ({ label: `${c.city} (${c.postalCode})`, value: c.players })),
    organizations: p.organizations.map((o) => ({ label: o.name, value: o.teams })),
    image: [
      { label: "Joueur·ses sans autorisation de droit à l'image", value: num(p.image.playersWithout) },
      { label: "Équipes concernées", value: num(p.image.teamsConcerned) },
    ],
  };
}

function dayView(d: DayTiming & { date?: string }): ManagerDay {
  const base = { dayIndex: d.dayIndex, label: dayTitle(d.dayIndex, d.date), planned: duration(d.plannedMinutes) };
  if (!d.actual) {
    return {
      ...base,
      actual: NOT_AVAILABLE,
      start: "—",
      end: "—",
      gap: "—",
      paused: "—",
      manualDelays: "—",
      measured: false,
    };
  }
  const a = d.actual;
  return {
    ...base,
    actual: duration(a.minutes),
    start: parisTime.format(new Date(a.start)),
    end: parisTime.format(new Date(a.end)),
    gap: signedDuration(a.gapMinutes),
    paused: duration(a.pausedMinutes),
    manualDelays: num(a.manualDelays),
    measured: true,
  };
}

function organisationView(o: OrganisationStats, days: ManagerStatsInput["days"]): ManagerStatsView["organisation"] {
  const gap = days && cumulatedGap(days);
  const corrections: Figure[] = [{ label: "Corrections de score", value: num(o.corrections.total) }];
  if (o.corrections.afterClose !== null) {
    corrections.push({ label: "dont après la fin du tournoi", value: num(o.corrections.afterClose) });
  }
  return {
    days: days && days.map(dayView),
    cumulatedGap: gap === null ? NOT_AVAILABLE : signedDuration(gap),
    corrections,
    staff: num(o.staffCount),
    resultsByWorkshop: o.resultsByWorkshop.map((w) => ({
      label: w.label,
      value: `${num(w.entered)} / ${num(w.planned)}`,
    })),
  };
}

/**
 * Durées des journées pour `managerStatsView`, datées par le planning publié : vide sans planning
 * publié, null si le planning n'a pas pu être lu.
 */
export function managerDays(
  read:
    | { ok: true; snapshot: Pick<ClosureSnapshot, "days" | "timeline"> }
    | { ok: false; reason: "no_schedule" | "read_error" },
  events: LiveEvent[],
): ManagerStatsInput["days"] {
  if (!read.ok) return read.reason === "no_schedule" ? [] : null;
  const dates = new Map(read.snapshot.days.map((d) => [d.dayIndex, d.date]));
  return dayTimings(events, read.snapshot).map((d) => ({ ...d, date: dates.get(d.dayIndex) }));
}

const teamLabel = (number: number | null, name: string) => (number !== null ? `n° ${number} ${name}` : name);

export function managerStatsView(input: ManagerStatsInput): ManagerStatsView {
  let sport: ManagerStatsView["sport"] = null;
  if (input.sport) {
    // Partie sportive de la page publique : mêmes chiffres, aucune participation.
    const pub = publicStatsView(input.sport, null, input.categories);
    sport = {
      teams: pub.teams,
      compareWith: pub.compareWith,
      rankEvolution: pub.rankEvolution,
      highlights: pub.highlights,
      workshops: pub.workshops,
      podiums: input.podiums.map((u) => ({
        unitId: u.id,
        label: u.label,
        complete: u.complete,
        rows: u.podium.map((r) => ({
          place: r.label,
          team: teamLabel(r.number, r.name),
          points: r.points !== null ? `${num(r.points)} pts` : "",
        })),
      })),
    };
  }
  return {
    participation: participationView(input.participation),
    sport,
    organisation: organisationView(input.organisation, input.days),
    audience: {
      total: input.views.total,
      days: input.views.days.map((d) => ({ label: dayLabel.format(new Date(`${d.day}T00:00:00Z`)), value: d.views })),
    },
  };
}
