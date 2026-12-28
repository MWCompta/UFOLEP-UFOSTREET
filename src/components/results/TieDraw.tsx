"use client";

import { useState } from "react";
import { CategoryBadge } from "@/components/categories/CategoryBadge";
import { callAction, NETWORK_ACTION_MESSAGE } from "@/lib/actions/call-action";
import { useActionTransition } from "@/lib/actions/use-action-transition";
import { mergeDraw } from "@/lib/results/table";
import type { CategoryTag } from "@/lib/schedule/views";

export type TieDrawProps = {
  tournamentId: string;
  /** Groupe de rencontre de l'égalité (la catégorie pour un groupe seul) : le tirage lui est rattaché. */
  groupId: string;
  /** Nom du groupe (« Mixte + Féminine »), ou de la catégorie. */
  groupLabel: string;
  rank: number;
  /** `category` : badge de la catégorie de l'équipe dans un groupe fusionné. */
  teams: { teamId: string; label: string; category?: CategoryTag | null }[];
  /** Tirage déjà enregistré pour le groupe (autres égalités comprises). */
  existingDraw: string[];
  setTieDraw: (input: {
    tournamentId: string;
    categoryId: string;
    teamIds: string[];
  }) => Promise<{ ok: true } | { ok: false; message: string }>;
  onSaved: () => void;
};

/**
 * Égalité non départagée d'un groupe de rencontre : la table fixe l'ordre (glisser-déposer, flèches ou
 * tirage au sort au hasard), puis l'enregistre (`set_tie_draw`, identifiant du groupe).
 */
export function TieDraw(props: TieDrawProps) {
  const [order, setOrder] = useState(() => props.teams.map((t) => t.teamId));
  const [dragged, setDragged] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useActionTransition();
  const label = new Map(props.teams.map((t) => [t.teamId, t.label]));
  const tag = new Map(props.teams.map((t) => [t.teamId, t.category ?? null]));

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
      const r = await callAction(
        () =>
          props.setTieDraw({
            tournamentId: props.tournamentId,
            categoryId: props.groupId,
            teamIds: mergeDraw(props.existingDraw, order),
          }),
        { message: NETWORK_ACTION_MESSAGE },
      );
      if (r.ok) props.onSaved();
      else setMessage(r.message);
    });

  return (
    <article
      className="flex flex-col gap-2 border-2 border-primary/40 p-3"
      aria-label={`Égalité ${props.groupLabel}`}
    >
      <h4 className="font-semibold">
        {props.groupLabel} · {props.rank === 1 ? "1re" : `${props.rank}e`} place à égalité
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
            className="flex cursor-grab items-center gap-2 border-2 border-primary/40 bg-paper px-2 py-1"
          >
            <span aria-hidden="true">⠿</span>
            <span className="flex-1">
              {props.rank + i}. {label.get(id)}
              {tag.get(id) && <CategoryBadge {...tag.get(id)!} />}
            </span>
            <button
              type="button"
              onClick={() => move(i, i - 1)}
              disabled={i === 0 || pending}
              aria-label={`Monter ${label.get(id)}`}
              className="min-h-11 min-w-11 border-2 border-primary text-primary disabled:opacity-40"
            >
              ↑
            </button>
            <button
              type="button"
              onClick={() => move(i, i + 1)}
              disabled={i === order.length - 1 || pending}
              aria-label={`Descendre ${label.get(id)}`}
              className="min-h-11 min-w-11 border-2 border-primary text-primary disabled:opacity-40"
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
          className="min-h-11 border-2 border-primary px-3 text-primary disabled:opacity-50"
        >
          Tirer au sort
        </button>
        <button
          type="button"
          onClick={save}
          disabled={pending}
          className="min-h-11 flex-1 bg-primary px-3 font-semibold text-on-primary disabled:opacity-50"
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
  /** Groupe de rencontre du tirage (la catégorie pour un groupe seul). */
  groupId: string;
  groupLabel: string;
  teamLabels: string[];
  setTieDraw: TieDrawProps["setTieDraw"];
  onSaved: () => void;
};

/** Tirage enregistré d'un groupe de rencontre, avec « Effacer le tirage » (confirmation en deux temps). */
export function ClearDraw(props: ClearDrawProps) {
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useActionTransition();

  const clear = () =>
    startTransition(async () => {
      const r = await callAction(
        () => props.setTieDraw({ tournamentId: props.tournamentId, categoryId: props.groupId, teamIds: [] }),
        { message: NETWORK_ACTION_MESSAGE },
      );
      setConfirming(false);
      if (r.ok) props.onSaved();
      else setMessage(r.message);
    });

  return (
    <li className="flex flex-wrap items-center gap-2 border-2 border-primary/40 px-2 py-1 text-sm">
      <span className="min-w-40 flex-1">
        <span className="font-semibold">{props.groupLabel}</span> : {props.teamLabels.join(", ")}
      </span>
      {confirming ? (
        <>
          <button
            type="button"
            onClick={clear}
            disabled={pending}
            className="min-h-11 bg-primary px-3 font-semibold text-on-primary disabled:opacity-50"
          >
            {pending ? "Effacement…" : "Confirmer l'effacement"}
          </button>
          <button
            type="button"
            onClick={() => setConfirming(false)}
            disabled={pending}
            className="min-h-11 border-2 border-primary px-3 text-primary"
          >
            Annuler
          </button>
        </>
      ) : (
        <button
          type="button"
          onClick={() => setConfirming(true)}
          className="min-h-11 border-2 border-primary px-3 text-primary"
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
