/** Données de test des statistiques du chargé (vue et bilan PDF) : totaux seulement. */
import type { DayTiming } from "@/lib/stats/organisation";
import type { ManagerStatsInput } from "@/lib/stats/manager-view";
import type { OrganisationStats, PageViews, ParticipationStats } from "@/lib/stats/schemas";
import type { SportStats } from "@/lib/stats/sport";

export const participation = (over: Partial<ParticipationStats> = {}): ParticipationStats => ({
  teams: { registered: 30, confirmed: 4, present: 20, forfeit: 2, waitlisted: 3, online: 25, onsite: 5 },
  players: { participants: 104, present: 90, forfeit: 8, registered: 130, waitlisted: 12 },
  presenceRate: 20 / 26,
  byCategory: [
    { categoryId: "c1", label: "11-14 ans", teams: 14, players: 56 },
    { categoryId: "c2", label: "15-17 ans", teams: 12, players: 48 },
  ],
  age: {
    average: 13.42,
    byYear: { lt11: 1, "11": 10, "12": 12, "13": 20, "14": 14, "15": 18, "16": 15, "17": 13, gt17: 1 },
    bands: [
      { band: "11-14", total: 56, licence: 30, ufopass: 10, tipo: 6, none: 10 },
      { band: "15-17", total: 46, licence: 25, ufopass: 15, tipo: 2, none: 4 },
    ],
  },
  gender: { F: 40, M: 60, X: 1, unknown: 3 },
  mixedTeams: { mixed: 8, total: 26 },
  geography: { qpv: 30, frr: 5, neither: 60, unknown: 9 },
  topCities: [{ city: "Nancy", postalCode: "54000", players: 40 }],
  organizations: [{ name: "MJC Lillebonne", teams: 6 }],
  affiliation: { licence: 150, ufopass: 62, tipo: 8, none: 14 },
  threshold: { count: 212, target: 250 },
  image: { playersWithout: 4, teamsConcerned: 3 },
  ...over,
});

export const organisation = (over: Partial<OrganisationStats> = {}): OrganisationStats => ({
  events: [],
  corrections: { total: 5, afterClose: 2 },
  staffCount: 7,
  resultsByWorkshop: [{ workshopId: "w1", label: "Foot", entered: 10, planned: 12 }],
  ...over,
});

export const views: PageViews = {
  total: 321,
  days: [
    { day: "2026-06-19", views: 21 },
    { day: "2026-06-20", views: 300 },
  ],
};

export const days: (DayTiming & { date?: string })[] = [
  {
    dayIndex: 1,
    date: "2026-06-20",
    plannedMinutes: 200,
    actual: {
      start: "2026-06-20T07:02:00.000Z",
      end: "2026-06-20T10:34:00.000Z",
      minutes: 212,
      gapMinutes: 12,
      pausedMinutes: 15,
      manualDelays: 2,
    },
  },
  { dayIndex: 2, date: "2026-06-21", plannedMinutes: 180, actual: null },
];

export const sport: SportStats = {
  teams: [],
  rankEvolution: [],
  workshops: [],
  closestWorkshopId: null,
  highlights: [
    {
      groupId: "c1",
      label: "11-14 ans",
      bestAttack: null,
      bestDefense: null,
      biggestWin: null,
    },
  ],
};

export const podiums: ManagerStatsInput["podiums"] = [
  {
    id: "c1",
    label: "11-14 ans",
    complete: true,
    podium: [
      { teamId: "t1", categoryId: "c1", number: 3, name: "Les Aigles", place: 1, label: "1er", points: 12 },
      { teamId: "t2", categoryId: "c1", number: 5, name: "Les Faucons", place: 2, label: "2e", points: null },
    ],
  },
];

export const input = (over: Partial<ManagerStatsInput> = {}): ManagerStatsInput => ({
  participation: participation(),
  sport,
  podiums,
  organisation: organisation(),
  days,
  views,
  categories: [],
  ...over,
});
