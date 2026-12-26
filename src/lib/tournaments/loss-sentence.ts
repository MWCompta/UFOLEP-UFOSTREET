const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/**
 * Ce qu'une suppression de tournoi emporte, pour la fenêtre de confirmation :
 * « 2 équipes, 7 joueur·ses inscrits et 3 joueur·ses seul·es seront supprimés. »
 * Les joueur·ses seul·es comptés sont ceux encore disponibles (les autres sont déjà dans une équipe).
 * Un comptage illisible (null) donne une phrase sans chiffres.
 */
export function lossSentence(teams: number | null, players: number | null, solos: number | null): string {
  if (teams === null || players === null || solos === null) {
    return "Les équipes, joueur·ses inscrits et joueur·ses seul·es seront supprimés.";
  }
  const t = plural(teams, "équipe", "équipes");
  const p = plural(players, "joueur·se inscrit", "joueur·ses inscrits");
  if (solos === 0) return `${t} et ${p} seront supprimés.`;
  return `${t}, ${p} et ${plural(solos, "joueur·se seul·e", "joueur·ses seul·es")} seront supprimés.`;
}
