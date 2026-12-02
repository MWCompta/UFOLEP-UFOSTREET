export type FamilyCounts = {
  classic: number;
  citizenship: number;
  urban: number;
  freestyle: number;
  rupture: number;
};

// Annexe A (livret) : seuil d'équipes → répartition indicative.
const ROWS: readonly { from: number; counts: FamilyCounts }[] = [
  { from: 6, counts: { classic: 1, citizenship: 1, urban: 1, freestyle: 1, rupture: 2 } },
  { from: 8, counts: { classic: 1, citizenship: 1, urban: 1, freestyle: 1, rupture: 2 } },
  { from: 10, counts: { classic: 2, citizenship: 1, urban: 1, freestyle: 1, rupture: 2 } },
  { from: 12, counts: { classic: 2, citizenship: 2, urban: 1, freestyle: 1, rupture: 3 } },
  { from: 14, counts: { classic: 2, citizenship: 2, urban: 2, freestyle: 1, rupture: 3 } },
  { from: 16, counts: { classic: 3, citizenship: 2, urban: 2, freestyle: 1, rupture: 4 } },
  { from: 18, counts: { classic: 3, citizenship: 3, urban: 2, freestyle: 1, rupture: 4 } },
  { from: 20, counts: { classic: 4, citizenship: 3, urban: 2, freestyle: 1, rupture: 4 } },
  { from: 22, counts: { classic: 4, citizenship: 3, urban: 3, freestyle: 1, rupture: 4 } },
  { from: 24, counts: { classic: 4, citizenship: 4, urban: 3, freestyle: 1, rupture: 4 } },
  { from: 26, counts: { classic: 5, citizenship: 4, urban: 3, freestyle: 1, rupture: 4 } },
  { from: 40, counts: { classic: 6, citizenship: 4, urban: 4, freestyle: 1, rupture: 4 } },
  { from: 48, counts: { classic: 6, citizenship: 5, urban: 5, freestyle: 2, rupture: 4 } },
  { from: 52, counts: { classic: 7, citizenship: 6, urban: 5, freestyle: 2, rupture: 4 } },
  { from: 56, counts: { classic: 8, citizenship: 6, urban: 6, freestyle: 2, rupture: 4 } },
  { from: 60, counts: { classic: 10, citizenship: 7, urban: 7, freestyle: 2, rupture: 4 } },
];

/** Répartition indicative du livret ; ligne inférieure la plus proche, null sous 6 équipes. */
export function suggestedDistribution(teamCount: number): FamilyCounts | null {
  if (teamCount < 6) return null;
  let found = ROWS[0];
  for (const row of ROWS) {
    if (row.from <= teamCount) found = row;
  }
  return { ...found.counts };
}
