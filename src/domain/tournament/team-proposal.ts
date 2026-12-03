export type ProposalAgent = { id: string; categoryId: string };
export type ProposedTeam = { categoryId: string; members: string[] };

/**
 * Regroupe les joueur·ses seul·es en équipes, catégorie par catégorie (jamais de mélange).
 * Par catégorie : k = floor(n / minPlayers) équipes (au moins 1), puis une équipe de plus
 * tant que la plus grande dépasserait maxPlayers. Répartition au tour par tour : les tailles
 * diffèrent d'au plus 1. Avec moins de minPlayers joueur·ses, une seule équipe (incomplète).
 * L'ordre d'entrée (date d'inscription croissante) est conservé dans chaque équipe ; les
 * catégories sortent dans l'ordre de leur première apparition.
 */
export function proposeTeams(agents: ProposalAgent[], minPlayers: number, maxPlayers: number): ProposedTeam[] {
  const min = Math.max(Math.floor(minPlayers), 1);
  const max = Math.max(Math.floor(maxPlayers), 1);

  const byCategory = new Map<string, string[]>();
  for (const a of agents) {
    const list = byCategory.get(a.categoryId);
    if (list) list.push(a.id);
    else byCategory.set(a.categoryId, [a.id]);
  }

  const out: ProposedTeam[] = [];
  for (const [categoryId, ids] of byCategory) {
    const n = ids.length;
    const k = Math.max(Math.floor(n / min), Math.ceil(n / max), 1);
    const groups: string[][] = Array.from({ length: k }, () => []);
    ids.forEach((id, i) => groups[i % k].push(id));
    for (const members of groups) out.push({ categoryId, members });
  }
  return out;
}

export type ReferentCandidate = { id: string; isMinor: boolean };

/**
 * Référent·e d'un groupe, comme la base : une personne adulte d'abord, puis l'ordre
 * d'inscription (l'ordre du tableau). Renvoie null pour un groupe vide.
 */
export function pickReferent<T extends ReferentCandidate>(members: T[]): T | null {
  return members.find((m) => !m.isMinor) ?? members[0] ?? null;
}
