import { TEAM_CHALLENGES } from "@/domain/gamification/catalogue";
import type { TeamChallenge } from "@/domain/gamification/types";
import { ChallengeShield } from "./ChallengeShield";

export type Workshop = { id: string; label: string };

/** Nom affiché d'un défi d'équipe : une Meilleure attaque porte son atelier. */
export function challengeName(
  { code, workshopId }: { code: TeamChallenge["code"]; workshopId?: string | null },
  workshops: Workshop[],
): string {
  const { name } = TEAM_CHALLENGES.find((c) => c.code === code)!;
  const workshop = workshops.find((w) => w.id === workshopId);
  return workshop ? `${name} · ${workshop.label}` : name;
}

/**
 * Carte de défis d'une équipe (spec module 8 § 7) : tous les défis proposés, en silhouette avec leur
 * règle courte, colorés une fois acquis ; une ligne par atelier pour Meilleure attaque.
 */
export function ChallengeCard({ challenges, workshops }: { challenges: TeamChallenge[]; workshops: Workshop[] }) {
  if (challenges.length === 0) return null;
  return (
    <ul className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
      {challenges.map((c) => {
        const name = challengeName(c, workshops);
        return (
          <li
            key={`${c.code}-${c.workshopId ?? ""}`}
            className="flex min-w-0 items-center gap-3 border-2 border-primary bg-background p-2"
          >
            <ChallengeShield code={c.code} state={c.state} size={48} name={name} />
            <span className="flex min-w-0 flex-col">
              <span
                className={`font-heading text-xl leading-none tracking-wide break-words ${c.state === "won" ? "" : "text-muted"}`}
              >
                {name}
              </span>
              <span className="text-sm text-muted">{TEAM_CHALLENGES.find((x) => x.code === c.code)!.rule}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
