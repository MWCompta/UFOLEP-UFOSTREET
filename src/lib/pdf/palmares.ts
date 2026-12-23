/**
 * Palmarès du tournoi (spec module 6a § 5.2) : aux couleurs du dispositif, podium et classement final
 * de chaque catégorie / groupe (« Résultats incomplets » si besoin), qualifiées confirmées pour la
 * finale nationale. Définition pdfmake pure ; uniquement des noms et numéros d'équipe, aucune donnée
 * de joueur·se.
 */
import type { Content, TableCell, TDocumentDefinitions } from "pdfmake/interfaces";
import { PROVISIONAL_UFOSTREET_THEME } from "@/domain/theme/tokens";
import { placeLabel } from "@/lib/finals/views";
import type { Closure, ClosureUnit } from "@/lib/closure/results";
import { FILL_HEADER, FONT_TITLE, baseDoc, type PdfTournament } from "./common";

export type PalmaresQualified = { categoryLabel: string; teamName: string };

export type PalmaresOptions = {
  tournament: PdfTournament;
  /** Couleurs du dispositif (thème) ; thème UFOSTREET provisoire par défaut. */
  colors?: { primary: string; onPrimary: string };
  /** Libellés des catégories : précisés dans un groupe fusionné. */
  categories?: { id: string; label: string }[];
};

const teamLabel = (number: number | null, name: string) => (number !== null ? `n° ${number} ${name}` : name);

function banner(t: PdfTournament, colors: { primary: string; onPrimary: string }): Content {
  return {
    table: {
      widths: ["*"],
      body: [
        [
          {
            stack: [
              { text: "PALMARÈS", font: FONT_TITLE, fontSize: 34, color: colors.onPrimary },
              { text: t.name, font: FONT_TITLE, fontSize: 20, color: colors.onPrimary },
              {
                text: [t.dates, t.location].filter(Boolean).join(" · "),
                fontSize: 10,
                color: colors.onPrimary,
              },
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

function unitSection(
  u: ClosureUnit,
  colors: { primary: string; onPrimary: string },
  categoryLabel: (id: string) => string | null,
): Content[] {
  const merged = u.categoryIds.length > 1;
  const withCategory = (name: string, categoryId: string) => {
    const label = merged ? categoryLabel(categoryId) : null;
    return label ? `${name} (${label})` : name;
  };
  const out: Content[] = [
    {
      text: u.label,
      font: FONT_TITLE,
      fontSize: 22,
      color: colors.primary,
      margin: [0, 8, 0, 2],
    },
  ];
  if (!u.complete) out.push({ text: "Résultats incomplets", bold: true, margin: [0, 0, 0, 4] });

  if (u.podium.length === 0) {
    out.push({ text: "Aucun résultat.", italics: true, margin: [0, 0, 0, 8] });
    return [{ stack: out, unbreakable: true }];
  }
  out.push({
    table: {
      widths: [80, "*", 50],
      body: u.podium.map((r): TableCell[] => {
        const first = r.place === 1;
        const style = first ? { fillColor: colors.primary, color: colors.onPrimary } : {};
        return [
          { text: r.label, font: FONT_TITLE, fontSize: 16, ...style },
          { text: withCategory(teamLabel(r.number, r.name), r.categoryId), bold: true, ...style },
          { text: r.points !== null ? `${r.points} pts` : "", alignment: "right", ...style },
        ];
      }),
    },
    layout: { hLineWidth: () => 0.5, vLineWidth: () => 0, paddingTop: () => 4, paddingBottom: () => 4 },
    margin: [0, 0, 0, 8],
  });
  // Intitulé, mention et podium jamais séparés par un saut de page.
  const head: Content = { stack: out, unbreakable: true };

  const isFinal = u.finalRows.some((r) => r.finalPlace !== undefined);
  const header = ["Place", "Équipe", "Points", "V", "N", "D", "Bonus"].map(
    (text): TableCell => ({ text, bold: true, fontSize: 9, fillColor: FILL_HEADER }),
  );
  return [
    head,
    { text: isFinal ? "Classement final" : "Classement", bold: true, fontSize: 11, margin: [0, 0, 0, 2] },
    {
      table: {
        headerRows: 1,
        widths: [60, "*", 36, 22, 22, 22, 32],
        body: [
          header,
          ...u.finalRows.map((r): TableCell[] => [
            isFinal && r.finalPlace !== undefined ? placeLabel(r.finalPlace, r.tied ?? false) : String(r.rank),
            withCategory(teamLabel(r.number, r.name), r.categoryId) + (r.forfeit ? " (forfait)" : ""),
            String(r.points),
            String(r.wins),
            String(r.draws),
            String(r.losses),
            String(r.bonus),
          ]),
        ],
      },
      layout: "lightHorizontalLines",
      fontSize: 9,
      margin: [0, 0, 0, 12],
    },
  ];
}

export function palmaresDoc(closure: Closure, qualified: PalmaresQualified[], options: PalmaresOptions): TDocumentDefinitions {
  const colors = options.colors ?? PROVISIONAL_UFOSTREET_THEME.colors;
  const labels = new Map((options.categories ?? []).map((c) => [c.id, c.label]));
  const content: Content[] = [banner(options.tournament, colors)];

  if (qualified.length > 0) {
    content.push(
      {
        text: "Qualifiées pour la finale nationale",
        font: FONT_TITLE,
        fontSize: 22,
        color: colors.primary,
        margin: [0, 0, 0, 4],
      },
      {
        ul: qualified.map((q) => ({ text: [{ text: `${q.categoryLabel} : `, bold: true }, q.teamName] })),
        margin: [0, 0, 0, 12],
      },
    );
  }
  for (const u of closure.units) content.push(...unitSection(u, colors, (id) => labels.get(id) ?? null));
  if (closure.units.length === 0) content.push({ text: "Aucune catégorie classée.", italics: true });

  return baseDoc({
    title: `Palmarès · ${options.tournament.name}`,
    versionLabel: "Palmarès",
    tournamentName: options.tournament.name,
    content,
  });
}
