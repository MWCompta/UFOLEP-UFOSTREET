/**
 * Vue du tableau de bord de saison (spec module 6c § 6.3) : textes prêts à afficher, partagés par la
 * page et l'export Excel. Fonction pure ; des totaux seulement, aucune donnée nominative. Valeur non
 * calculable : « — » (jamais NaN).
 */
import { STATUS_LABELS } from "@/domain/tournament/status";
import { AFFILIATION_LABELS } from "@/lib/registration/forms";
import { AGE_BAND_KEYS, AGE_YEAR_KEYS } from "@/lib/stats/schemas";
import type { SeasonStats, SeasonStatus } from "./schemas";

export type Figure = { label: string; value: string };
export type Bar = { label: string; value: number };

export type SeasonRow = {
  tournamentId: string;
  name: string;
  committee: string;
  /** JJ/MM/AAAA. */
  date: string;
  status: string;
  /** « à venir » (inscriptions ouvertes ou closes), « en cours », ou null (terminé, archivé). */
  phase: "à venir" | "en cours" | null;
  nationalQualifier: string;
  teams: number;
  participants: number;
  presenceRate: string;
  girlsShare: string;
  /** « N / 250 ». */
  licencesUfopass: string;
  returningShare: string;
};

export type SeasonView = {
  /** « Aucun tournoi pour cette saison », ou null s'il y a au moins un tournoi. */
  empty: string | null;
  /** Note quand aucun tournoi n'est encore terminé ou archivé, sinon null. */
  noCounted: string | null;
  tournaments: Figure[];
  teams: Figure[];
  players: Figure[];
  averageAge: string;
  ageByYear: Bar[];
  ageBands: { label: string; total: number; affiliation: Bar[] }[];
  affiliation: Bar[];
  gender: Bar[];
  loyalty: Figure[];
  rows: SeasonRow[];
  cities: { city: string; postalCode: string; players: number }[];
};

export const EMPTY_SEASON = "Aucun tournoi pour cette saison";
export const NO_COUNTED_TOURNAMENT =
  "Aucun tournoi terminé ou archivé pour le moment : les chiffres de participation sont à zéro.";
export const LOYALTY_LIMIT =
  "Une faute de frappe dans un nom ou une date fait compter deux personnes : vérifiez les personnes en double possible.";
/** Note sous le tableau des tournois (colonnes « Équipes » et « Participant·es »). */
export const ROWS_NOTE =
  "Tournoi terminé ou archivé : équipes ayant pris part (confirmées, présentes ou forfait) et leurs joueur·ses. Tournoi à venir ou en cours : équipes inscrites (hors refusées) et leurs joueur·ses.";
/** Repère Licences + UFOPASS par tournoi. */
export const LICENCES_TARGET = 250;

const num = (n: number) => n.toLocaleString("fr-FR");
const percent = (rate: number | null) =>
  rate === null || !Number.isFinite(rate) ? "—" : `${Math.round(rate * 100)} %`;
const ratio = (part: number, total: number) => (total > 0 ? part / total : null);
/** « 12 (34 %) » ; « 0 (—) » sans dénominateur. */
const countShare = (part: number, total: number) => `${num(part)} (${percent(ratio(part, total))})`;
const frDate = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}`;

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

const STATUS_ORDER: SeasonStatus[] = [
  "registration_open",
  "registration_closed",
  "in_progress",
  "finished",
  "archived",
];

function phaseOf(status: SeasonStatus): SeasonRow["phase"] {
  if (status === "registration_open" || status === "registration_closed") return "à venir";
  if (status === "in_progress") return "en cours";
  return null;
}

export function seasonView(stats: SeasonStats): SeasonView {
  const p = stats.participation;
  const participants = p.players.participants;
  return {
    empty: stats.tournaments.total === 0 ? EMPTY_SEASON : null,
    noCounted: stats.tournaments.total > 0 && p.tournamentsCounted === 0 ? NO_COUNTED_TOURNAMENT : null,
    tournaments: [
      { label: "Tournois", value: num(stats.tournaments.total) },
      ...STATUS_ORDER.map((s) => ({ label: STATUS_LABELS[s], value: num(stats.tournaments.byStatus[s]) })),
      { label: "Comptés (terminés ou archivés)", value: num(p.tournamentsCounted) },
    ],
    teams: [
      { label: "Inscrites", value: num(p.teams.registered) },
      { label: "Ayant pris part", value: num(p.teams.counted) },
      { label: "Présentes", value: num(p.teams.present) },
      { label: "Inscrites en amont", value: num(p.teams.online) },
      { label: "Inscrites sur place", value: num(p.teams.onsite) },
      { label: "Taux de présence", value: percent(p.presenceRate) },
      { label: "Équipes mixtes", value: countShare(p.teams.mixed, p.teams.counted) },
    ],
    players: [
      { label: "Participant·es", value: num(participants) },
      { label: "Présent·es", value: num(p.players.present) },
      { label: "Filles", value: countShare(p.girls, participants) },
      { label: "Garçons", value: countShare(p.boys, participants) },
      { label: "QPV", value: countShare(p.qpv, participants) },
      { label: "FRR", value: countShare(p.frr, participants) },
      { label: "Droit à l'image accordé", value: countShare(p.imageConsent, participants) },
    ],
    averageAge:
      p.averageAge === null ? "—" : `${p.averageAge.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} ans`,
    ageByYear: AGE_YEAR_KEYS.map((k) => ({ label: AGE_YEAR_LABELS[k], value: p.byYear[k] })),
    ageBands: AGE_BAND_KEYS.map((b) => {
      const c = p.bands[b];
      return {
        label: `${b.replace("-", "–")} ans`,
        total: c.licence + c.ufopass + c.tipo + c.none,
        affiliation: affiliationBars(c),
      };
    }),
    affiliation: affiliationBars(p.affiliation),
    gender: [
      { label: "Filles", value: p.girls },
      { label: "Garçons", value: p.boys },
    ],
    loyalty: [
      { label: "Personnes distinctes venues", value: num(stats.loyalty.distinctPersons) },
      {
        label: "Déjà venues à un tournoi précédent de la saison",
        value: countShare(stats.loyalty.returningPersons, stats.loyalty.distinctPersons),
      },
    ],
    rows: stats.rows.map((r) => ({
      tournamentId: r.tournamentId,
      name: r.name,
      committee: r.committee,
      date: frDate(r.startsOn),
      status: STATUS_LABELS[r.status],
      phase: phaseOf(r.status),
      nationalQualifier: r.nationalQualifier ? "Oui" : "Non",
      teams: r.teams,
      participants: r.participants,
      presenceRate: percent(r.presenceRate),
      girlsShare: percent(r.girlsShare),
      licencesUfopass: `${num(r.licencesUfopass)} / ${num(LICENCES_TARGET)}`,
      returningShare: percent(r.returningShare),
    })),
    cities: stats.cities,
  };
}
