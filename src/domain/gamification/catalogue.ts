/** Noms, règles courtes et priorités d'animation des défis (spec module 8 § 5, § 6, § 10). */
import type { ChallengeEvent } from "./animations";
import type { CollectiveCode, TeamChallengeCode } from "./types";

/** L'ordre est celui de la carte de défis. */
export const TEAM_CHALLENGES: { code: TeamChallengeCode; name: string; rule: string }[] = [
  { code: "serie", name: "Série", rule: "3 victoires de suite" },
  { code: "invaincus", name: "Invaincus", rule: "Aucune défaite sur le tournoi" },
  { code: "equilibristes", name: "Équilibristes", rule: "Au moins 2/3 de matchs nuls" },
  { code: "meilleure_attaque", name: "Meilleure attaque", rule: "Meilleure moyenne de buts sur l'atelier" },
  { code: "remontada", name: "Remontada", rule: "Passer des 2 dernières places au premier tiers du groupe" },
  { code: "muraille", name: "Muraille", rule: "3 matchs sans encaisser de but" },
  { code: "rebond", name: "Rebond", rule: "2 fois une victoire juste après une défaite" },
  { code: "finisseurs", name: "Finisseurs", rule: "Gagner les 3 derniers matchs" },
  { code: "briseurs", name: "Briseurs de codes", rule: "Gagner toutes ses ruptures" },
  { code: "tir_groupe", name: "Tir groupé", rule: "Marquer à chaque match" },
  { code: "demarrage", name: "Démarrage canon", rule: "Gagner les 2 premiers matchs" },
];

export const COLLECTIVE_CHALLENGES: { code: CollectiveCode; name: string; rule: string }[] = [
  { code: "personne_banc", name: "Personne sur le banc", rule: "Chaque équipe gagne au moins un match" },
  { code: "zero_forfait", name: "Zéro forfait", rule: "Aucun forfait" },
  { code: "dans_les_temps", name: "Dans les temps", rule: "15 min de retard au plus sur le tournoi" },
  { code: "tous_presents", name: "Tous présents", rule: "Toutes les équipes prévues la veille sont là" },
  { code: "suspense", name: "Suspense", rule: "Un groupe se joue au dernier tour" },
];

/** Plus petit = annoncé d'abord : défi collectif, puis Remontada et Invaincus, puis les autres. */
export function challengePriority(e: ChallengeEvent): 0 | 1 | 2 {
  if (e.kind === "collective") return 0;
  return e.code === "remontada" || e.code === "invaincus" ? 1 : 2;
}
