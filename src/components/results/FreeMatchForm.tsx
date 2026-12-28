"use client";

import { useEffect, useRef, useState } from "react";
import { CategoryBadge } from "@/components/categories/CategoryBadge";
import { callAction, NETWORK_ACTION_MESSAGE } from "@/lib/actions/call-action";
import { useActionTransition } from "@/lib/actions/use-action-transition";
import type { CategoryTag } from "@/lib/schedule/views";

export type FreeMatchFormProps = {
  tournamentId: string;
  breakId: string;
  workshopId: string;
  title: string;
  /**
   * Équipes confirmées ou présentes (groupe de la catégorie filtrée, ou toutes), avec leur groupe de
   * rencontre et, dans un groupe fusionné, le badge de leur catégorie.
   */
  teams: { teamId: string; label: string; groupId: string; groupLabel: string; category: CategoryTag | null }[];
  /** Au moins un groupe fusionné : le choix porte sur le groupe (« Groupe »), sinon sur la catégorie. */
  byGroup: boolean;
  createFreeMatch: (input: {
    tournamentId: string;
    breakId: string;
    workshopId: string;
    teamIds: string[];
    requestId?: string;
  }) => Promise<{ ok: true; matchId: string } | { ok: false; message: string }>;
  onCreated: (matchId: string) => void;
  onClose: () => void;
};

/** Rupture libre : la table choisit les équipes (un groupe de rencontre), crée la rencontre puis la saisit. */
export function FreeMatchForm(props: FreeMatchFormProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const groups = [...new Map(props.teams.map((t) => [t.groupId, t.groupLabel])).entries()];
  const [groupId, setGroupId] = useState(groups[0]?.[0] ?? "");
  const [selected, setSelected] = useState<string[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useActionTransition();
  // Identifiant de demande : le même pour chaque nouvel essai de la même sélection (réponse perdue :
  // la base renvoie la rencontre déjà créée), un nouveau dès que la sélection change.
  const request = useRef<{ key: string; id: string } | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    // Pas de close() au démontage : en développement, le double montage de StrictMode ferait arriver
    // l’événement « close » après la réouverture et fermerait le dialogue (le nœud retiré du DOM
    // quitte de lui-même la couche supérieure).
  }, []);

  const toggle = (id: string, on: boolean) =>
    setSelected((prev) => (on ? [...prev, id] : prev.filter((x) => x !== id)));

  const create = () => {
    const key = selected.join(",");
    if (request.current?.key !== key) request.current = { key, id: crypto.randomUUID() };
    const requestId = request.current.id;
    startTransition(async () => {
      const r = await callAction(
        () =>
          props.createFreeMatch({
            tournamentId: props.tournamentId,
            breakId: props.breakId,
            workshopId: props.workshopId,
            teamIds: selected,
            requestId,
          }),
        { message: NETWORK_ACTION_MESSAGE },
      );
      if (r.ok) props.onCreated(r.matchId);
      else setMessage(r.message);
    });
  };

  return (
    <dialog
      ref={ref}
      onClose={props.onClose}
      aria-label={`Ajouter un résultat · ${props.title}`}
      className="m-auto w-[calc(100%-1.5rem)] max-w-xl border-2 border-primary bg-paper p-0 text-current shadow-[6px_6px_0_var(--color-secondary)] backdrop:bg-black/50"
    >
      <div className="flex max-h-[90vh] flex-col gap-3 overflow-y-auto p-4">
        <div className="flex items-start justify-between gap-2">
          <h3 className="font-semibold">Ajouter un résultat · {props.title}</h3>
          <button
            type="button"
            onClick={() => ref.current?.close()}
            className="min-h-11 border-2 border-primary px-3 text-primary"
          >
            Fermer
          </button>
        </div>
        {groups.length > 1 && (
          <label className="flex flex-col gap-1 text-sm">
            {props.byGroup ? "Groupe" : "Catégorie"}
            <select
              className="min-h-11 border-2 border-primary/40 bg-paper px-2 text-base"
              value={groupId}
              onChange={(e) => {
                setGroupId(e.target.value);
                setSelected([]);
              }}
            >
              {groups.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-sm">Équipes de la rencontre (dans l&apos;ordre de saisie)</legend>
          {props.teams
            .filter((t) => t.groupId === groupId)
            .map((t) => (
              <label key={t.teamId} className="flex min-h-11 items-center gap-2 border-2 border-primary/40 px-2">
                <input
                  type="checkbox"
                  className="size-5"
                  checked={selected.includes(t.teamId)}
                  onChange={(e) => toggle(t.teamId, e.target.checked)}
                  disabled={pending}
                />
                {t.label}
                {t.category && <CategoryBadge {...t.category} />}
              </label>
            ))}
        </fieldset>
        <button
          type="button"
          onClick={create}
          disabled={pending || selected.length === 0}
          className="min-h-12 bg-primary px-4 text-lg font-semibold text-on-primary disabled:opacity-50"
        >
          {pending ? "Création…" : `Créer la rencontre (${selected.length} équipe${selected.length > 1 ? "s" : ""})`}
        </button>
        {message && (
          <p role="alert" className="text-sm">
            {message}
          </p>
        )}
      </div>
    </dialog>
  );
}
