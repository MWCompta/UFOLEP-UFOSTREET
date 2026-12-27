import { COLLECTIVE_CHALLENGES } from "@/domain/gamification/catalogue";
import type { GamificationState } from "@/domain/gamification/types";

const CHIP = "shrink-0 border-4 border-[#111111] px-5 pt-2.5 pb-1.5 font-heading text-4xl leading-none tracking-wide";

/**
 * Vue « Défis du tournoi » de l'écran géant (spec module 8 § 10) : défis collectifs et leur état, lisibles
 * à 10 m ; un défi non proposé n'est pas affiché. En attente : « À venir » avant le premier résultat,
 * puis « En cours ». `collective` null : pas encore calculé.
 */
export function ScreenChallenges({
  collective,
  played,
}: {
  collective: GamificationState["collective"] | null;
  /** Rencontres comptées qui ont un résultat. */
  played: number;
}) {
  const waiting = played > 0 ? "En cours" : "À venir";
  const badge = {
    pending: { text: waiting, className: "bg-[#FFFFFF] text-[#111111]" },
    won: { text: "Réussi", className: "bg-[#FFD400] text-[#111111]" },
    failed: { text: "Raté", className: "bg-[#111111] text-[#FFFFFF]" },
  };
  const shown = COLLECTIVE_CHALLENGES.flatMap(({ code, name, rule }) => {
    const state = collective?.find((c) => c.code === code)?.state;
    return state && state !== "not_offered" ? [{ code, name, rule, state }] : [];
  });
  return (
    <section aria-label="Défis du tournoi" className="flex min-h-0 flex-1 flex-col gap-6">
      <h2 className="text-6xl leading-none">
        <span className="brush">Défis</span> du tournoi
      </h2>
      {shown.length === 0 ? (
        <p className="m-auto text-5xl text-muted">{collective ? "Aucun défi du tournoi" : "Chargement…"}</p>
      ) : (
        <ul className="flex min-h-0 flex-col gap-3">
          {shown.map(({ code, name, rule, state }) => (
            <li
              key={code}
              data-state={state}
              className={`flex items-center justify-between gap-8 border-4 border-primary px-8 py-2 ${state === "won" ? "bg-secondary text-on-secondary" : "bg-background"}`}
            >
              <span className="flex min-w-0 flex-col gap-2">
                <span className="font-heading text-5xl leading-none tracking-wide">{name}</span>
                <span className={`text-2xl ${state === "won" ? "" : "text-muted"}`}>{rule}</span>
              </span>
              <span className={`${CHIP} ${badge[state].className}`}>{badge[state].text}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
