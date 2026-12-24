import type { SeasonStats } from "@/lib/season/schemas";

const bands = (licence: number, ufopass: number, tipo: number, none: number) => ({ licence, ufopass, tipo, none });

/** Réponse type de `season_stats` : deux tournois terminés, un à venir. */
export function seasonStats(over: Partial<SeasonStats> = {}): SeasonStats {
  return {
    tournaments: {
      total: 3,
      byStatus: { registration_open: 1, registration_closed: 0, in_progress: 0, finished: 1, archived: 1 },
    },
    participation: {
      tournamentsCounted: 2,
      teams: { registered: 30, present: 24, online: 26, onsite: 4, counted: 28, mixed: 7 },
      players: { participants: 120, present: 100 },
      presenceRate: 0.8571,
      girls: 48,
      boys: 72,
      averageAge: 13.4,
      byYear: { lt11: 2, "11": 10, "12": 20, "13": 30, "14": 20, "15": 15, "16": 13, "17": 8, gt17: 2 },
      bands: { "11-14": bands(30, 20, 10, 20), "15-17": bands(10, 10, 6, 10) },
      affiliation: bands(42, 32, 16, 30),
      qpv: 30,
      frr: 6,
      imageConsent: 110,
    },
    loyalty: { distinctPersons: 110, returningPersons: 10 },
    rows: [
      {
        tournamentId: "t1",
        name: "UFOSTREET Nancy",
        committee: "Meurthe-et-Moselle",
        startsOn: "2026-10-03",
        status: "archived",
        nationalQualifier: true,
        teams: 14,
        participants: 60,
        presenceRate: 0.8571,
        girlsShare: 0.4,
        licencesUfopass: 37,
        returningShare: 0,
      },
      {
        tournamentId: "t2",
        name: "=UFOSTREET Metz",
        committee: "Moselle",
        startsOn: "2026-11-14",
        status: "finished",
        nationalQualifier: false,
        teams: 14,
        participants: 60,
        presenceRate: 0.8571,
        girlsShare: 0.4,
        licencesUfopass: 37,
        returningShare: 0.2,
      },
      {
        tournamentId: "t3",
        name: "UFOSTREET Épinal",
        committee: "Vosges",
        startsOn: "2027-03-20",
        status: "registration_open",
        nationalQualifier: true,
        teams: 5,
        participants: 22,
        presenceRate: null,
        girlsShare: null,
        licencesUfopass: 9,
        returningShare: null,
      },
    ],
    cities: [
      { city: "Nancy", postalCode: "54000", players: 50 },
      { city: "Metz", postalCode: "57000", players: 40 },
    ],
    ...over,
  };
}

/** Saison sans aucun tournoi (zéros, taux null). */
export function emptySeasonStats(): SeasonStats {
  const zero = bands(0, 0, 0, 0);
  return {
    tournaments: {
      total: 0,
      byStatus: { registration_open: 0, registration_closed: 0, in_progress: 0, finished: 0, archived: 0 },
    },
    participation: {
      tournamentsCounted: 0,
      teams: { registered: 0, present: 0, online: 0, onsite: 0, counted: 0, mixed: 0 },
      players: { participants: 0, present: 0 },
      presenceRate: null,
      girls: 0,
      boys: 0,
      averageAge: null,
      byYear: { lt11: 0, "11": 0, "12": 0, "13": 0, "14": 0, "15": 0, "16": 0, "17": 0, gt17: 0 },
      bands: { "11-14": zero, "15-17": zero },
      affiliation: zero,
      qpv: 0,
      frr: 0,
      imageConsent: 0,
    },
    loyalty: { distinctPersons: 0, returningPersons: 0 },
    rows: [],
    cities: [],
  };
}
