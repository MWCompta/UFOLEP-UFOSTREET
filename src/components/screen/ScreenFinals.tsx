import type { PublicFinals, PublicFinalPeriod } from "@/lib/finals/schemas";
import { bracketView, type FinalMatchCard } from "@/lib/finals/views";

type Team = (id: string | null) => string | null;

function Side({
  name,
  source,
  score,
  won,
  forfeit,
  shootout,
}: {
  name: string | null;
  source: string;
  score: number | null;
  won: boolean;
  forfeit: boolean;
  shootout: number | null;
}) {
  return (
    <div className={`flex items-baseline gap-3 rounded px-3 py-2 ${won ? "bg-primary text-on-primary" : ""}`}>
      <span className={`min-w-0 flex-1 truncate text-4xl ${name ? "font-semibold" : "text-muted italic"}`}>
        {name ?? source}
        {forfeit && " (forfait)"}
      </span>
      {score !== null && (
        <span className="shrink-0 font-heading text-5xl tabular-nums">
          {score}
          {shootout !== null && <span className="ml-2 text-3xl">({shootout})</span>}
        </span>
      )}
    </div>
  );
}

function MatchCard({ card, teamName, note }: { card: FinalMatchCard; teamName: Team; note?: string | null }) {
  const started = card.live || card.done || card.periods.some((p) => p.entered);
  const won = (id: string | null) => card.done && id !== null && card.winner === id;
  return (
    <div className="flex flex-col gap-1 rounded border-2 border-text p-3">
      <p className="font-heading text-3xl">
        {card.label}
        {card.live && <span className="ml-3 rounded bg-secondary px-2 text-on-secondary">En cours</span>}
      </p>
      <Side
        name={teamName(card.teamA)}
        source={card.sourceLabelA}
        score={started && card.teamA ? card.score.a : null}
        won={won(card.teamA)}
        forfeit={card.forfeitTeam !== null && card.forfeitTeam === card.teamA}
        shootout={card.shootout?.a ?? null}
      />
      <Side
        name={teamName(card.teamB)}
        source={card.sourceLabelB}
        score={started && card.teamB ? card.score.b : null}
        won={won(card.teamB)}
        forfeit={card.forfeitTeam !== null && card.forfeitTeam === card.teamB}
        shootout={card.shootout?.b ?? null}
      />
      {note && <p className="text-3xl font-semibold">{note}</p>}
    </div>
  );
}

/** Note d'une période lancée : son libellé, et pour un point du vainqueur le NOM de l'équipe qui l'a remportée. */
function periodNote(card: FinalMatchCard, period: PublicFinalPeriod | undefined, teamName: Team): string | null {
  if (!period) return null;
  if (period.mode === "winner_point" && period.winnerSide) {
    const team = teamName(period.winnerSide === "a" ? card.teamA : card.teamB);
    return `${period.label} : point pour ${team ?? "l'équipe gagnante"}`;
  }
  return `${period.label} · ${period.minutes} min${period.extra ? " (prolongation)" : ""}`;
}

/**
 * Écran géant, mode « Phase finale » : rencontres des périodes en cours (grandes cartes) ou tableau
 * d'une catégorie. Noms d'équipes seulement ; aucune donnée de joueur·se, motif ni auteur.
 */
export function ScreenFinals({
  finals,
  view,
  slots,
  categories,
  teamName,
}: {
  finals: PublicFinals;
  view: { mode: "live"; matches: FinalMatchCard[] } | { mode: "bracket"; categoryId: string };
  /** Périodes lancées ensemble (`public_live.state.finalSlots`). */
  slots: { matchId: string; idx: number }[];
  categories: { id: string; label: string }[];
  teamName: Team;
}) {
  if (view.mode === "live") {
    const cols = view.matches.length > 2 ? 2 : 1;
    return (
      <section aria-label="Phase finale" className="flex min-h-0 flex-1 flex-col gap-6">
        <h2 className="text-center text-7xl">Phase finale</h2>
        <div className="grid min-h-0 flex-1 content-center gap-6" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
          {view.matches.map((card) => {
            const idxs = slots.filter((s) => s.matchId === card.id).map((s) => s.idx);
            const period = card.periods.find((p) => idxs.includes(p.idx));
            const cat = finals.categories.find((c) => c.matches.some((m) => m.id === card.id));
            return (
              <div key={card.id} className="flex flex-col gap-2">
                <p className="text-4xl text-muted">{categories.find((c) => c.id === cat?.categoryId)?.label}</p>
                <MatchCard card={card} teamName={teamName} note={periodNote(card, period, teamName)} />
              </div>
            );
          })}
        </div>
      </section>
    );
  }

  const cat = finals.categories.find((c) => c.categoryId === view.categoryId);
  const rounds = cat ? bracketView(cat, finals).rounds : [];
  return (
    <section aria-label="Phase finale" className="flex min-h-0 flex-1 flex-col gap-6">
      <h2 className="text-center text-7xl">
        Phase finale · {categories.find((c) => c.id === view.categoryId)?.label}
      </h2>
      <div
        className="grid min-h-0 flex-1 content-center gap-8"
        style={{ gridTemplateColumns: `repeat(${Math.max(rounds.length, 1)}, 1fr)` }}
      >
        {rounds.map((r) => (
          <div key={r.round} className="flex min-w-0 flex-col justify-center gap-5">
            <h3 className="border-b-4 border-secondary pb-1 text-4xl">{r.label}</h3>
            {r.matches.map((m) => (
              <MatchCard key={m.id} card={m} teamName={teamName} />
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}
