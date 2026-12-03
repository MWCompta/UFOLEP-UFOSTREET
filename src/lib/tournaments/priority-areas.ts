export type PriorityCounts = { qpv: number; frr: number; unknown: number };

/**
 * Compteurs affichés au chargé de tournoi. Une personne en QPV et en commune FRR
 * est comptée dans les deux ; « non déterminé·e » = ni QPV ni FRR connus
 * (adresse saisie à la main, sans coordonnées ni code commune).
 */
export function countPriorityAreas(players: { in_qpv: boolean | null; in_frr: boolean | null }[]): PriorityCounts {
  const counts: PriorityCounts = { qpv: 0, frr: 0, unknown: 0 };
  for (const p of players) {
    if (p.in_qpv === true) counts.qpv++;
    if (p.in_frr === true) counts.frr++;
    if (p.in_qpv === null && p.in_frr === null) counts.unknown++;
  }
  return counts;
}
