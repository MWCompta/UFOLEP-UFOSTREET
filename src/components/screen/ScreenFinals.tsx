import { CategoryBadge } from "@/components/categories/CategoryBadge";
import type { PublicFinals, PublicFinalPeriod } from "@/lib/finals/schemas";
import { bracketView, type FinalMatchCard } from "@/lib/finals/views";
import type { StandingsSnapshot } from "@/domain/ranking/standings";
import { categoryTags } from "@/lib/results/standings-tables";
import type { CategoryTag } from "@/lib/schedule/views";

type Team = (id: string | null) => string | null;

/** Taille du texte selon le nombre de cartes visibles ensemble (lisible à 10 m tant que ça tient). */
type Density = "large" | "compact" | "tiny";
const densityOf = (count: number): Density => (count <= 2 ? "large" : count <= 4 ? "compact" : "tiny");
const SIZE = {
  large: { label: "text-3xl", name: "text-4xl", score: "text-5xl", sub: "text-3xl", pad: "p-3", gap: "gap-1" },
  compact: { label: "text-2xl", name: "text-3xl", score: "text-4xl", sub: "text-2xl", pad: "p-2", gap: "gap-0.5" },
  tiny: { label: "text-xl", name: "text-2xl", score: "text-3xl", sub: "text-xl", pad: "p-2", gap: "gap-0" },
} as const;

function Side({
  name,
  category,
  source,
  score,
  won,
  forfeit,
  shootout,
  size,
}: {
  name: string | null;
  /** Badge de catégorie (tableau d'un groupe fusionné jusqu'à la fin). */
  category: CategoryTag | null | undefined;
  source: string;
  score: number | null;
  won: boolean;
  forfeit: boolean;
  shootout: number | null;
  size: (typeof SIZE)[Density];
}) {
  return (
    <div className={`flex items-baseline gap-3 rounded px-3 py-1 ${won ? "bg-primary text-on-primary" : ""}`}>
      <span className={`min-w-0 flex-1 truncate ${size.name} ${name ? "font-semibold" : "text-muted italic"}`}>
        {name ?? source}
        {forfeit && " (forfait)"}
      </span>
      {name && category && <CategoryBadge {...category} className={`shrink-0 self-center ${size.sub}`} />}
      {score !== null && (
        <span className={`shrink-0 font-heading ${size.score} tabular-nums`}>
          {score}
          {shootout !== null && <span className="ml-2 text-[0.6em]">({shootout})</span>}
        </span>
      )}
    </div>
  );
}

function MatchCard({
  card,
  teamName,
  note,
  density,
}: {
  card: FinalMatchCard;
  teamName: Team;
  note?: string | null;
  density: Density;
}) {
  const size = SIZE[density];
  const started = card.live || card.done || card.periods.some((p) => p.entered);
  const won = (id: string | null) => card.done && id !== null && card.winner === id;
  return (
    <div className={`flex min-w-0 flex-col ${size.gap} rounded border-2 border-text ${size.pad}`}>
      <p className={`font-heading ${size.label}`}>
        {card.label}
        {card.live && <span className="ml-3 rounded bg-secondary px-2 text-on-secondary">En cours</span>}
      </p>
      <Side
        name={teamName(card.teamA)}
        category={card.categoryA}
        source={card.sourceLabelA}
        score={started && card.teamA ? card.score.a : null}
        won={won(card.teamA)}
        forfeit={card.forfeitTeam !== null && card.forfeitTeam === card.teamA}
        shootout={card.shootout?.a ?? null}
        size={size}
      />
      <Side
        name={teamName(card.teamB)}
        category={card.categoryB}
        source={card.sourceLabelB}
        score={started && card.teamB ? card.score.b : null}
        won={won(card.teamB)}
        forfeit={card.forfeitTeam !== null && card.forfeitTeam === card.teamB}
        shootout={card.shootout?.b ?? null}
        size={size}
      />
      {note && <p className={`${size.sub} truncate font-semibold`}>{note}</p>}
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
 * d'une unité de qualification (catégorie, ou groupe fusionné jusqu'à la fin : nom du groupe, badge de
 * catégorie par équipe). Numéros et noms d'équipes seulement (« n° X Nom », tronqués à la densité de la
 * carte) ; aucune donnée de joueur·se, motif ni auteur.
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
  /** Catégories de l'instantané (couleur des badges). */
  categories: StandingsSnapshot["categories"];
  teamName: Team;
}) {
  // Nom de l'unité : celui de la catégorie dans l'instantané (comme avant), sinon celui du groupe lu.
  const unitLabel = (cat: PublicFinals["categories"][number]) =>
    categories.find((c) => c.id === cat.categoryId)?.label ?? cat.label;
  if (view.mode === "live") {
    const n = view.matches.length;
    const density = densityOf(n);
    const cols = n <= 1 ? 1 : n <= 4 ? 2 : n <= 9 ? 4 : 5;
    return (
      <section aria-label="Phase finale" className="flex min-h-0 flex-1 flex-col gap-6">
        <h2 className="text-center text-7xl">Phase finale</h2>
        <div className="grid min-h-0 flex-1 content-center gap-4 overflow-hidden" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
          {view.matches.map((card) => {
            const idxs = slots.filter((s) => s.matchId === card.id).map((s) => s.idx);
            const period = card.periods.find((p) => idxs.includes(p.idx));
            const cat = finals.categories.find((c) => c.matches.some((m) => m.id === card.id));
            return (
              <div key={card.id} className="flex min-w-0 flex-col gap-1">
                <p className={`${SIZE[density].label} truncate text-muted`}>{cat && unitLabel(cat)}</p>
                <MatchCard card={card} teamName={teamName} note={periodNote(card, period, teamName)} density={density} />
              </div>
            );
          })}
        </div>
      </section>
    );
  }

  const cat = finals.categories.find((c) => c.categoryId === view.categoryId);
  const rounds = cat ? bracketView(cat, finals, categoryTags(categories)).rounds : [];
  const density = densityOf(Math.max(1, ...rounds.map((r) => r.matches.length)));
  return (
    <section aria-label="Phase finale" className="flex min-h-0 flex-1 flex-col gap-6">
      <h2 className="text-center text-7xl">
        Phase finale · {cat && unitLabel(cat)}
      </h2>
      <div
        className="grid min-h-0 flex-1 content-center gap-6 overflow-hidden"
        style={{ gridTemplateColumns: `repeat(${Math.max(rounds.length, 1)}, 1fr)` }}
      >
        {rounds.map((r) => (
          <div key={r.round} className="flex min-w-0 flex-col justify-center gap-3">
            <h3 className={`border-b-4 border-secondary pb-1 ${density === "tiny" ? "text-2xl" : "text-4xl"}`}>{r.label}</h3>
            {r.matches.map((m) => (
              <MatchCard key={m.id} card={m} teamName={teamName} density={density} />
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}
