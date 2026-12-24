/**
 * Bilan du tournoi (spec module 6b § 6.6) : participation complète, podiums, faits marquants
 * sportifs, organisation et audience, aux couleurs du dispositif. Définition pdfmake pure, à partir
 * de la vue de l'onglet « Statistiques » ; des totaux et des noms d'équipe seulement, aucune liste
 * nominative.
 */
import type { Content, TableCell, TDocumentDefinitions } from "pdfmake/interfaces";
import { PROVISIONAL_UFOSTREET_THEME } from "@/domain/theme/tokens";
import {
  DAYS_LOAD_ERROR,
  PLANNED_DURATION_NOTE,
  type Bar,
  type Figure,
  type ManagerStatsView,
} from "@/lib/stats/manager-view";
import { FILL_HEADER, FONT_TITLE, baseDoc, type PdfTournament } from "./common";

type Colors = { primary: string; onPrimary: string };

export type BilanOptions = {
  tournament: PdfTournament;
  /** Couleurs du dispositif (thème) ; thème UFOSTREET provisoire par défaut. */
  colors?: Colors;
};

const header = (labels: string[]): TableCell[] =>
  labels.map(
    (text, i): TableCell => ({
      text,
      bold: true,
      fontSize: 9,
      fillColor: FILL_HEADER,
      alignment: i === 0 ? "left" : "right",
    }),
  );

function banner(t: PdfTournament, colors: Colors): Content {
  return {
    table: {
      widths: ["*"],
      body: [
        [
          {
            stack: [
              { text: "BILAN", font: FONT_TITLE, fontSize: 34, color: colors.onPrimary },
              { text: t.name, font: FONT_TITLE, fontSize: 20, color: colors.onPrimary },
              { text: [t.dates, t.location].filter(Boolean).join(" · "), fontSize: 10, color: colors.onPrimary },
            ],
            fillColor: colors.primary,
            margin: [12, 10, 12, 10],
          },
        ],
      ],
    },
    layout: "noBorders",
    margin: [0, 0, 0, 16],
  };
}

const sectionTitle = (text: string, colors: Colors): Content => ({
  text,
  font: FONT_TITLE,
  fontSize: 24,
  color: colors.primary,
  margin: [0, 12, 0, 4],
});

const subTitle = (text: string): Content => ({ text, bold: true, fontSize: 11, margin: [0, 8, 0, 2] });

/** Tableau libellé / valeur ; les en-têtes restent avec leurs lignes. */
function table(head: string[], rows: (string | number)[][], widths?: (string | number)[]): Content {
  return {
    table: {
      headerRows: 1,
      dontBreakRows: true,
      widths: widths ?? ["*", ...head.slice(1).map(() => "auto")],
      body: [
        header(head),
        ...rows.map((r) => r.map((c, i): TableCell => ({ text: String(c), alignment: i === 0 ? "left" : "right" }))),
      ],
    },
    layout: "lightHorizontalLines",
    fontSize: 9,
    margin: [0, 0, 0, 6],
  };
}

const figures = (head: string, rows: Figure[]) =>
  table(
    [head, ""],
    rows.map((r) => [r.label, r.value]),
  );
const bars = (head: string[], rows: Bar[]) =>
  table(
    head,
    rows.map((r) => [r.label, r.value.toLocaleString("fr-FR")]),
  );
const empty = (text: string): Content => ({ text, italics: true, margin: [0, 0, 0, 6] });

function participation(p: ManagerStatsView["participation"], colors: Colors): Content[] {
  return [
    sectionTitle("Participation", colors),
    { text: p.threshold, bold: true, fontSize: 12, margin: [0, 0, 0, 6] },
    {
      columns: [
        { width: "*", stack: [figures("Équipes", p.teams)] },
        { width: "*", stack: [figures("Joueur·ses", p.players)] },
      ],
      columnGap: 16,
    },
    subTitle("Par catégorie"),
    p.byCategory.length === 0
      ? empty("Aucune catégorie.")
      : table(
          ["Catégorie", "Équipes", "Joueur·ses"],
          p.byCategory.map((c) => [c.label, c.teams, c.players]),
        ),
    subTitle(`Âge au premier jour (moyenne : ${p.averageAge})`),
    {
      columns: [
        { width: "*", stack: [bars(["Par année", "Joueur·ses"], p.ageByYear)] },
        {
          width: "*",
          stack: [
            table(
              ["Tranche", "Total", ...(p.ageBands[0]?.affiliation.map((a) => a.label) ?? [])],
              p.ageBands.map((b) => [b.label, b.total, ...b.affiliation.map((a) => a.value)]),
            ),
          ],
        },
      ],
      columnGap: 16,
    },
    {
      columns: [
        {
          width: "*",
          stack: [subTitle(`Genre (équipes mixtes : ${p.mixedTeams})`), bars(["Genre", "Joueur·ses"], p.gender)],
        },
        { width: "*", stack: [subTitle("Affiliation"), bars(["Affiliation", "Joueur·ses"], p.affiliation)] },
      ],
      columnGap: 16,
    },
    {
      columns: [
        { width: "*", stack: [subTitle("Géographie"), bars(["Lieu de vie", "Joueur·ses"], p.geography)] },
        { width: "*", stack: [subTitle("Droit à l'image"), figures("Sans autorisation", p.image)] },
      ],
      columnGap: 16,
    },
    subTitle("Communes les plus représentées"),
    p.topCities.length === 0 ? empty("Aucune commune.") : bars(["Commune", "Joueur·ses"], p.topCities),
    subTitle("Structures d'origine"),
    p.organizations.length === 0 ? empty("Aucune structure.") : bars(["Structure", "Équipes"], p.organizations),
  ];
}

function sport(s: ManagerStatsView["sport"], colors: Colors): Content[] {
  const out: Content[] = [sectionTitle("Sport", colors)];
  if (!s) return [...out, empty("Statistiques sportives non disponibles.")];

  out.push(subTitle("Podiums"));
  if (s.podiums.length === 0) out.push(empty("Aucune catégorie classée."));
  for (const u of s.podiums) {
    out.push({
      stack: [
        { text: u.complete ? u.label : `${u.label} — résultats incomplets`, bold: true, margin: [0, 4, 0, 2] },
        u.rows.length === 0
          ? empty("Aucun résultat.")
          : table(
              ["Place", "Équipe", "Points"],
              u.rows.map((r) => [r.place, r.team, r.points || "—"]),
              [60, "*", 50],
            ),
      ],
      unbreakable: true,
    });
  }

  out.push(subTitle("Faits marquants"));
  for (const h of s.highlights) {
    const items: Content[] = [];
    if (h.bestAttack)
      items.push({ text: `Meilleure attaque : ${h.bestAttack.team} (${h.bestAttack.goalsFor} marqués)` });
    if (h.bestDefense) {
      items.push({ text: `Meilleure défense : ${h.bestDefense.team} (${h.bestDefense.goalsAgainst} encaissés)` });
    }
    if (h.biggestWin) {
      const w = h.biggestWin;
      items.push({
        text: `Plus large victoire : ${w.winner} contre ${w.loser}, ${w.gap} d'écart${w.workshop ? ` (${w.workshop})` : ""}`,
      });
    }
    out.push({
      stack: [
        { text: h.label, bold: true, margin: [0, 4, 0, 2] },
        items.length === 0 ? empty("Aucune rencontre à score jouée.") : { ul: items, margin: [0, 0, 0, 4] },
      ],
      unbreakable: true,
    });
  }
  const closest = s.workshops.find((w) => w.closest);
  if (closest) {
    out.push({
      text: [{ text: "Atelier le plus disputé : ", bold: true }, closest.label],
      margin: [0, 4, 0, 0],
    });
  }
  return out;
}

function organisation(o: ManagerStatsView["organisation"], colors: Colors): Content[] {
  return [
    sectionTitle("Organisation", colors),
    subTitle("Durée des journées"),
    o.days === null
      ? empty(DAYS_LOAD_ERROR)
      : o.days.length === 0
        ? empty("Aucune journée au planning publié.")
        : table(
            ["Journée", "Prévue", "Réelle", "Début", "Fin", "Écart", "Pauses", "Retards ajoutés"],
            o.days.map((d) => [d.label, d.planned, d.actual, d.start, d.end, d.gap, d.paused, d.manualDelays]),
          ),
    { text: PLANNED_DURATION_NOTE, fontSize: 8, italics: true, margin: [0, 0, 0, 4] },
    { text: [{ text: "Retard cumulé : ", bold: true }, o.cumulatedGap], margin: [0, 0, 0, 6] },
    figures("Saisie", [...o.corrections, { label: "Membres du staff", value: o.staff }]),
    subTitle("Rencontres saisies par atelier"),
    o.resultsByWorkshop.length === 0
      ? empty("Aucun atelier.")
      : table(
          ["Atelier", "Saisies / prévues"],
          o.resultsByWorkshop.map((w) => [w.label, w.value]),
        ),
  ];
}

function audience(a: ManagerStatsView["audience"], colors: Colors): Content[] {
  return [
    sectionTitle("Audience", colors),
    { text: [{ text: "Consultations des pages publiques : ", bold: true }, a.total.toLocaleString("fr-FR")] },
    a.days.length === 0 ? empty("Aucune consultation.") : bars(["Jour", "Consultations"], a.days),
  ];
}

export function bilanDoc(view: ManagerStatsView, opts: BilanOptions): TDocumentDefinitions {
  const colors = opts.colors ?? PROVISIONAL_UFOSTREET_THEME.colors;
  return baseDoc({
    title: `Bilan · ${opts.tournament.name}`,
    versionLabel: "Bilan",
    tournamentName: opts.tournament.name,
    content: [
      banner(opts.tournament, colors),
      ...participation(view.participation, colors),
      ...sport(view.sport, colors),
      ...organisation(view.organisation, colors),
      ...audience(view.audience, colors),
    ],
  });
}
