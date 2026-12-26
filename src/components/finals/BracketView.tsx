"use client";

import Link from "next/link";
import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { StandingsSnapshot } from "@/domain/ranking/standings";
import { CategoryBadge } from "@/components/categories/CategoryBadge";
import { useFinals } from "@/components/finals/useFinals";
import { bracketView, finalsState, qualificationUnits, type FinalMatchCard } from "@/lib/finals/views";
import { categoryTags, snapshotPlayGroups } from "@/lib/results/standings-tables";
import type { CategoryTag } from "@/lib/schedule/views";
import { NOTICE } from "@/components/espace/TournamentFlash";

/**
 * Phase finale publique (spec § 5.7) : onglets par unité de qualification (catégorie, ou groupe fusionné
 * jusqu'à la fin, titré du nom du groupe, badge de catégorie par équipe), tableau en liste de tours (aucun
 * défilement horizontal sur téléphone), score cumulé, détail des périodes, rencontre en cours mise en avant.
 * Lecture directe de `public_finals` toutes les 10 s, calcul dans le navigateur.
 */
export function BracketView({ slug, snapshot }: { slug: string; snapshot: StandingsSnapshot }) {
  const finals = useFinals(slug);
  const names = useMemo(
    () => new Map(snapshot.teams.map((t) => [t.teamId, t.number !== null ? `n° ${t.number} ${t.name}` : t.name])),
    [snapshot.teams],
  );
  const qualified = useMemo(
    () =>
      qualificationUnits(snapshot.categories, snapshotPlayGroups(snapshot.categories, finals?.groups)).filter(
        (u) => finalsState(finals?.categories.find((x) => x.categoryId === u.id)) !== "none",
      ),
    [snapshot.categories, finals],
  );
  const [active, setActive] = useState("");
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const base = useId();

  if (!finals) {
    return (
      <p role="status" className="text-muted">
        Chargement…
      </p>
    );
  }
  if (qualified.length === 0) {
    return (
      <p role="status" className={NOTICE.info}>
        La phase finale n&apos;a pas encore commencé.
      </p>
    );
  }

  const current = qualified.find((c) => c.id === active) ?? qualified[0];
  const onKey = (e: KeyboardEvent, i: number) => {
    const n = qualified.length;
    const next = e.key === "ArrowRight" ? (i + 1) % n : e.key === "ArrowLeft" ? (i - 1 + n) % n : null;
    if (next === null) return;
    e.preventDefault();
    setActive(qualified[next].id);
    tabs.current[next]?.focus();
  };
  const cat = finals.categories.find((x) => x.categoryId === current.id)!;
  const { rounds } = bracketView(cat, finals, categoryTags(snapshot.categories));
  const done = finalsState(cat) === "done";
  const teamName = (id: string | null) => (id ? (names.get(id) ?? "Équipe") : null);

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {qualified.length > 1 && (
        <div
          role="tablist"
          aria-label={qualified.some((u) => u.isGroup) ? "Groupes" : "Catégories"}
          className="flex flex-wrap gap-2"
        >
          {qualified.map((c, i) => (
            <button
              key={c.id}
              ref={(el) => {
                tabs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`${base}-tab-${c.id}`}
              aria-selected={current.id === c.id}
              aria-controls={`${base}-panel`}
              tabIndex={current.id === c.id ? 0 : -1}
              onClick={() => setActive(c.id)}
              onKeyDown={(e) => onKey(e, i)}
              className={`min-h-11 border-2 border-primary px-3.5 pt-2 pb-1 font-heading text-lg leading-none tracking-wide focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                current.id === c.id ? "bg-primary text-secondary" : "bg-background text-text"
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
      )}
      <section
        id={`${base}-panel`}
        role={qualified.length > 1 ? "tabpanel" : undefined}
        aria-labelledby={qualified.length > 1 ? `${base}-tab-${current.id}` : undefined}
        aria-label={qualified.length > 1 ? undefined : current.label}
        className="flex min-w-0 flex-col gap-5"
      >
        {done && (
          <p role="status" className="rounded border border-primary p-3 font-semibold">
            Phase finale terminée.{" "}
            <Link href={`/t/${slug}/classement`} className="text-primary underline">
              Voir le classement final
            </Link>
          </p>
        )}
        {rounds.map((r) => (
          <div key={r.round} className="flex flex-col gap-2">
            <h2 className="text-2xl break-words">{r.label}</h2>
            <ul className="flex flex-col gap-2">
              {r.matches.map((m) => (
                <li key={m.id}>
                  <MatchCard match={m} teamName={teamName} />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>
    </div>
  );
}

function MatchCard({ match: m, teamName }: { match: FinalMatchCard; teamName: (id: string | null) => string | null }) {
  const side = (
    team: string | null,
    category: CategoryTag | null | undefined,
    source: string,
    score: number,
    shoot: number | null,
  ) => {
    const won = m.done && m.winner !== null && m.winner === team;
    const forfeit = m.forfeitTeam !== null && m.forfeitTeam === team;
    return (
      <div className={`flex items-baseline justify-between gap-3 ${won ? "font-bold" : ""}`}>
        <span className="min-w-0 break-words">
          {team ? teamName(team) : <span className="font-normal text-muted italic">{source}</span>}
          {team && category && <CategoryBadge {...category} />}
          {forfeit && (
            <span className="ml-2 rounded border border-muted px-1.5 text-xs font-semibold uppercase">forfait</span>
          )}
          {won && <span className="sr-only"> (vainqueur)</span>}
        </span>
        {(m.done || m.periods.some((p) => p.entered)) && (
          <span className="font-heading text-2xl tabular-nums">
            {score}
            {shoot !== null && <span className="ml-1 text-base font-normal">({shoot})</span>}
          </span>
        )}
      </div>
    );
  };
  const entered = m.periods.filter((p) => p.entered);
  return (
    <article
      aria-label={m.label}
      className={`flex flex-col gap-2 rounded border-2 p-3 ${m.live ? "border-secondary bg-background shadow" : "border-muted"}`}
    >
      <header className="flex items-center justify-between gap-2 text-sm">
        <h3 className="font-semibold">{m.label}</h3>
        {m.live && (
          <span className="rounded bg-secondary px-2 py-0.5 text-xs font-bold tracking-wide text-on-secondary uppercase">
            En cours
          </span>
        )}
        {m.done && <span className="text-muted">Terminée</span>}
      </header>
      {side(m.teamA, m.categoryA, m.sourceLabelA, m.score.a, m.shootout?.a ?? null)}
      {side(m.teamB, m.categoryB, m.sourceLabelB, m.score.b, m.shootout?.b ?? null)}
      {entered.length > 0 && (
        <ul className="flex flex-col gap-0.5 border-t border-muted pt-2 text-sm text-muted">
          {entered.map((p) => (
            <li key={p.idx} className="flex justify-between gap-2">
              <span className="min-w-0 break-words">{p.label}</span>
              <span className="min-w-0 text-right break-words tabular-nums">
                {p.mode === "winner_point"
                  ? p.winnerSide
                    ? `point pour ${teamName(p.winnerSide === "a" ? m.teamA : m.teamB) ?? "l'équipe gagnante"}`
                    : "—"
                  : `${p.scoreA ?? 0} - ${p.scoreB ?? 0}`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}
