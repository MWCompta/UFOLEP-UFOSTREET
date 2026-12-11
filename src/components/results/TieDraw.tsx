"use client";

import { useState, useTransition } from "react";
import { mergeDraw } from "@/lib/results/table";

export type TieDrawProps = {
  tournamentId: string;
  categoryId: string;
  categoryLabel: string;
  rank: number;
  teams: { teamId: string; label: string }[];
  /** Tirage déjà enregistré pour la catégorie (autres groupes compris). */
  existingDraw: string[];
  setTieDraw: (input: {
    tournamentId: string;
    categoryId: string;
    teamIds: string[];
  }) => Promise<{ ok: true } | { ok: false; message: string }>;
  onSaved: () => void;
};

/**
 * Égalité non départagée : la table fixe l'ordre (glisser-déposer, flèches ou
 * tirage au sort au hasard), puis l'enregistre (`set_tie_draw`).
 */
export function TieDraw(props: TieDrawProps) {
  const [order, setOrder] = useState(() => props.teams.map((t) => t.teamId));
  const [dragged, setDragged] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const label = new Map(props.teams.map((t) => [t.teamId, t.label]));

  const move = (from: number, to: number) => {
    if (to < 0 || to >= order.length || from === to) return;
    const next = [...order];
    const [id] = next.splice(from, 1);
    next.splice(to, 0, id);
    setOrder(next);
    setMessage(null);
  };

  const shuffle = () => {
    const next = [...order];
    for (let i = next.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [next[i], next[j]] = [next[j], next[i]];
    }
    setOrder(next);
    setMessage(null);
  };

  const save = () =>
    startTransition(async () => {
      const r = await props.setTieDraw({
        tournamentId: props.tournamentId,
        categoryId: props.categoryId,
        teamIds: mergeDraw(props.existingDraw, order),
      });
      if (r.ok) props.onSaved();
      else setMessage(r.message);
    });

  return (
    <article
      className="flex flex-col gap-2 rounded border border-muted p-3"
      aria-label={`Égalité ${props.categoryLabel}`}
    >
      <h4 className="font-semibold">
        {props.categoryLabel} · {props.rank === 1 ? "1re" : `${props.rank}e`} place à égalité
      </h4>
      <ol className="flex flex-col gap-1">
        {order.map((id, i) => (
          <li
            key={id}
            draggable
            onDragStart={() => setDragged(id)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => {
              if (dragged) move(order.indexOf(dragged), i);
              setDragged(null);
            }}
            className="flex cursor-grab items-center gap-2 rounded border border-muted bg-surface px-2 py-1"
          >
            <span aria-hidden="true">⠿</span>
            <span className="flex-1">
              {props.rank + i}. {label.get(id)}
            </span>
            <button
              type="button"
              onClick={() => move(i, i - 1)}
              disabled={i === 0 || pending}
              aria-label={`Monter ${label.get(id)}`}
              className="min-h-11 min-w-11 rounded border border-primary text-primary disabled:opacity-40"
            >
              ↑
            </button>
            <button
              type="button"
              onClick={() => move(i, i + 1)}
              disabled={i === order.length - 1 || pending}
              aria-label={`Descendre ${label.get(id)}`}
              className="min-h-11 min-w-11 rounded border border-primary text-primary disabled:opacity-40"
            >
              ↓
            </button>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={shuffle}
          disabled={pending}
          className="min-h-11 rounded border border-primary px-3 text-primary disabled:opacity-50"
        >
          Tirer au sort
        </button>
        <button
          type="button"
          onClick={save}
          disabled={pending}
          className="min-h-11 flex-1 rounded bg-primary px-3 font-semibold text-on-primary disabled:opacity-50"
        >
          {pending ? "Enregistrement…" : "Enregistrer cet ordre"}
        </button>
      </div>
      {message && (
        <p role="alert" className="text-sm">
          {message}
        </p>
      )}
    </article>
  );
}

export type ClearDrawProps = {
  tournamentId: string;
  categoryId: string;
  categoryLabel: string;
  teamLabels: string[];
  setTieDraw: TieDrawProps["setTieDraw"];
  onSaved: () => void;
};

/** Tirage enregistré d'une catégorie, avec « Effacer le tirage » (confirmation en deux temps). */
export function ClearDraw(props: ClearDrawProps) {
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const clear = () =>
    startTransition(async () => {
      const r = await props.setTieDraw({ tournamentId: props.tournamentId, categoryId: props.categoryId, teamIds: [] });
      setConfirming(false);
      if (r.ok) props.onSaved();
      else setMessage(r.message);
    });

  return (
    <li className="flex flex-wrap items-center gap-2 rounded border border-muted px-2 py-1 text-sm">
      <span className="min-w-40 flex-1">
        <span className="font-semibold">{props.categoryLabel}</span> : {props.teamLabels.join(", ")}
      </span>
      {confirming ? (
        <>
          <button
            type="button"
            onClick={clear}
            disabled={pending}
            className="min-h-11 rounded bg-primary px-3 font-semibold text-on-primary disabled:opacity-50"
          >
            {pending ? "Effacement…" : "Confirmer l'effacement"}
          </button>
          <button
            type="button"
            onClick={() => setConfirming(false)}
            disabled={pending}
            className="min-h-11 rounded border border-primary px-3 text-primary"
          >
            Annuler
          </button>
        </>
      ) : (
        <button
          type="button"
          onClick={() => setConfirming(true)}
          className="min-h-11 rounded border border-primary px-3 text-primary"
        >
          Effacer le tirage
        </button>
      )}
      {message && (
        <span role="alert" className="w-full">
          {message}
        </span>
      )}
    </li>
  );
}
