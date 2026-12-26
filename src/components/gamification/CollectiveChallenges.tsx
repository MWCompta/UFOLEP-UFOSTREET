import { COLLECTIVE_CHALLENGES } from "@/domain/gamification/catalogue";
import type { GamificationState } from "@/domain/gamification/types";
import { ProgressBar } from "./ProgressBar";

const CHIP = "shrink-0 border-2 border-[#111111] px-2 pt-1 pb-0.5 font-heading text-lg leading-none tracking-wide";

/**
 * Défis collectifs du tournoi et barre d'avancement (spec module 8 § 6, § 7) : état en clair, un défi
 * non proposé n'est pas affiché. En attente : « À venir » avant le premier résultat, puis « En cours ».
 */
export function CollectiveChallenges({
  collective,
  progress,
}: {
  collective: GamificationState["collective"];
  /** Absent : avancement inconnu, pas de barre. */
  progress?: GamificationState["progress"];
}) {
  const waiting = progress && progress.played > 0 ? "En cours" : "À venir";
  const badge = {
    pending: { text: waiting, className: "bg-[#FFFFFF] text-[#111111]" },
    won: { text: "Réussi", className: "bg-[#FFD400] text-[#111111]" },
    failed: { text: "Raté", className: "bg-[#111111] text-[#FFFFFF]" },
  };
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {progress && <ProgressBar played={progress.played} planned={progress.planned} />}
      <ul className="flex min-w-0 flex-col gap-2">
        {COLLECTIVE_CHALLENGES.map(({ code, name, rule }) => {
          const state = collective.find((c) => c.code === code)?.state;
          if (!state || state === "not_offered") return null;
          return (
            <li
              key={code}
              data-state={state}
              className="flex min-w-0 items-center justify-between gap-3 border-2 border-primary bg-background p-2"
            >
              <span className="flex min-w-0 flex-col">
                <span className="font-heading text-xl leading-none tracking-wide">{name}</span>
                <span className="text-sm text-muted">{rule}</span>
              </span>
              <span className={`${CHIP} ${badge[state].className}`}>{badge[state].text}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
