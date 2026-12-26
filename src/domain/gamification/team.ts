/** Défis d'équipe calculés sur les seules rencontres de l'équipe (spec module 8 § 5). */
import { teamFinished, teamSequence } from "./sequence";
import type { ChallengeState, GamificationInput, TeamChallenge, TeamChallengeCode } from "./types";

type SimpleCode = Exclude<TeamChallengeCode, "meilleure_attaque" | "remontada">;

const CODES: SimpleCode[] = [
  "serie",
  "invaincus",
  "equilibristes",
  "muraille",
  "rebond",
  "finisseurs",
  "briseurs",
  "tir_groupe",
  "demarrage",
];

/** Défi « dès … » : acquis dès que rempli, raté seulement quand l'équipe n'a plus de rencontre. */
const asSoonAs = (met: boolean, finished: boolean): ChallengeState => (met ? "won" : finished ? "failed" : "pending");

/** Défi « à la fin » : en attente jusqu'à la dernière rencontre, sauf échec déjà certain. */
const atTheEnd = (met: boolean, finished: boolean, lost = false): ChallengeState =>
  lost ? "failed" : !finished ? "pending" : met ? "won" : "failed";

export function simpleTeamChallenges(input: GamificationInput, teamId: string): TeamChallenge[] {
  if (input.results.teamStatus[teamId] === "forfeit") return CODES.map((code) => ({ code, state: "failed" }));

  const finished = teamFinished(input, teamId);
  const matches = teamSequence(input, teamId);
  // Les rencontres sans issue sont sautées.
  const outcomes = matches.map((m) => m.mine.outcome).filter((o) => o !== "none");
  const scores = matches.map((m) => m.mine.score).filter((s) => s !== null);
  const ruptures = matches.filter((m) => m.result.phase === "rupture").map((m) => m.mine.outcome);

  let streak = 0;
  let longestStreak = 0;
  let bounces = 0;
  outcomes.forEach((o, i) => {
    streak = o === "win" ? streak + 1 : 0;
    longestStreak = Math.max(longestStreak, streak);
    if (o === "win" && outcomes[i - 1] === "loss") bounces += 1;
  });
  const draws = outcomes.filter((o) => o === "draw").length;
  const cleanSheets = matches.filter((m) => m.mine.goalsAgainst === 0).length;
  const firstTwo = outcomes.slice(0, 2);
  const lastThree = outcomes.slice(-3);

  const states: Record<SimpleCode, ChallengeState> = {
    serie: asSoonAs(longestStreak >= 3, finished),
    invaincus: atTheEnd(outcomes.length >= 3, finished, outcomes.includes("loss")),
    equilibristes: atTheEnd(outcomes.length >= 3 && draws * 3 >= outcomes.length * 2, finished),
    muraille: asSoonAs(cleanSheets >= 3, finished),
    rebond: asSoonAs(bounces >= 2, finished),
    finisseurs: atTheEnd(lastThree.length === 3 && lastThree.every((o) => o === "win"), finished),
    // « Toutes gagnées » : une rupture sans issue n'est pas gagnée.
    briseurs: atTheEnd(ruptures.length >= 2, finished, ruptures.some((o) => o !== "win")),
    tir_groupe: atTheEnd(scores.length >= 3, finished, scores.includes(0)),
    demarrage: firstTwo.some((o) => o !== "win") ? "failed" : asSoonAs(firstTwo.length === 2, finished),
  };
  return CODES.map((code) => ({ code, state: states[code] }));
}
