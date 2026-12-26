"use client";

import { useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { checkClass } from "@/components/ui/Field";
import { SectionTitle } from "@/components/ui/SectionTitle";
import { groupLabel, type PlayGroup } from "@/domain/schedule/groups";
import { allGroups, composeGroups, type GroupAction, type GroupCategory } from "@/lib/tournaments/play-groups";
import type { PlayGroupsResult } from "@/app/(tournoi)/espace/tournois/[id]/categories/actions";
import { NOTICE } from "@/components/ui/Notice";

const FINALS_OPTIONS = [
  { merged: false, label: "Première phase seulement" },
  { merged: true, label: "Jusqu'à la fin" },
];

const same = (a: PlayGroup[], b: PlayGroup[]) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Section « Rencontres entre catégories » de la page Catégories : regrouper
 * des catégories (elles se rencontrent au planning et au classement), séparer
 * un groupe, choisir jusqu'où dure la fusion. Chaque action est enregistrée
 * aussitôt ; un planning enregistré n'est supprimé qu'après confirmation.
 */
export function PlayGroupsEditor({
  tournamentId,
  categories,
  groups,
  savePlayGroups,
}: {
  tournamentId: string;
  /** Catégories du tournoi, dans l'ordre `sort_order`. */
  categories: GroupCategory[];
  /** Groupes fusionnés enregistrés. */
  groups: PlayGroup[];
  savePlayGroups: (tournamentId: string, groups: PlayGroup[], clearSchedule: boolean) => Promise<PlayGroupsResult>;
}) {
  const saved = allGroups(categories, groups);
  // Composition affichée pendant l'enregistrement (rétablie si la base refuse).
  const [current, setOptimistic] = useOptimistic(saved);
  const [checked, setChecked] = useState<string[]>([]);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [confirming, setConfirming] = useState<PlayGroup[] | null>(null);
  const [pending, startTransition] = useTransition();
  // Confirmation affichée : le focus va sur son premier bouton (une fois par demande).
  const dialog = useRef<HTMLDivElement>(null);
  const focused = useRef<PlayGroup[] | null>(null);
  useEffect(() => {
    if (!confirming || pending || focused.current === confirming) return;
    focused.current = confirming;
    dialog.current?.querySelector("button")?.focus();
  }, [confirming, pending]);

  const save = (next: PlayGroup[], clearSchedule: boolean) =>
    startTransition(async () => {
      setOptimistic(next);
      const r = await savePlayGroups(tournamentId, next, clearSchedule);
      if (r.ok) {
        setConfirming(null);
        setChecked([]);
        setMessage({ text: "Groupes enregistrés.", error: false });
      } else if (r.code === "PLAY_GROUPS_SCHEDULE_EXISTS" && !clearSchedule) {
        setMessage(null);
        setConfirming(next);
      } else {
        setConfirming(null);
        setMessage({ text: r.message, error: true });
      }
    });

  const apply = (action: GroupAction) => {
    const next = composeGroups(categories, current, action);
    if (same(next, current)) return;
    setMessage(null);
    save(next, false);
  };

  if (categories.length < 2) {
    return (
      <section aria-labelledby="groupes-titre" className="flex flex-col gap-2">
        <SectionTitle id="groupes-titre">Rencontres entre catégories</SectionTitle>
        <p className="text-sm text-muted">Il faut au moins deux catégories pour en regrouper.</p>
      </section>
    );
  }

  const toggle = (id: string, on: boolean) =>
    setChecked((c) => (on ? [...c.filter((x) => x !== id), id] : c.filter((x) => x !== id)));
  const groupOfCategory = (id: string) => current.find((g) => g.categoryIds.includes(id));

  return (
    <section aria-labelledby="groupes-titre" className="flex min-w-0 flex-col gap-3">
      <SectionTitle id="groupes-titre">Rencontres entre catégories</SectionTitle>
      <p className="text-sm">
        Les équipes des catégories d&apos;un même groupe se rencontrent au planning et partagent un classement. Par
        défaut, chaque catégorie joue seule.
      </p>

      <ul className="flex flex-col gap-2" aria-label="Groupes de rencontre">
        {current.map((g) => {
          const name = groupLabel(g, categories);
          const merged = g.categoryIds.length > 1;
          return (
            <li key={g.id} className="flex min-w-0 flex-col gap-2 border-2 border-primary bg-background p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-heading text-2xl leading-none tracking-wide break-words">{name}</span>
                {merged ? (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={pending}
                    onClick={() => apply({ kind: "split", groupId: g.id })}
                    aria-label={`Séparer ${name}`}
                  >
                    Séparer
                  </Button>
                ) : (
                  <span className="text-sm text-muted">Joue seule</span>
                )}
              </div>
              {merged && (
                <fieldset className="flex flex-col gap-1" disabled={pending}>
                  <legend className="text-sm">Ensemble pendant :</legend>
                  {FINALS_OPTIONS.map((o) => (
                    <label key={String(o.merged)} className="flex min-h-11 items-center gap-3 text-sm">
                      <input
                        type="radio"
                        className={checkClass}
                        name={`fusion-${g.id}`}
                        checked={g.finalsMerged === o.merged}
                        onChange={() => apply({ kind: "finals", groupId: g.id, merged: o.merged })}
                      />
                      {o.label}
                    </label>
                  ))}
                </fieldset>
              )}
            </li>
          );
        })}
      </ul>

      <fieldset className="flex flex-col gap-2 border-2 border-dashed border-primary p-3" disabled={pending}>
        <legend className="px-1 font-heading text-lg leading-none tracking-wide">Catégories à regrouper</legend>
        {categories.map((c) => {
          const g = groupOfCategory(c.id);
          return (
            <label key={c.id} className="flex min-h-11 items-center gap-3 text-sm">
              <input
                type="checkbox"
                className={checkClass}
                checked={checked.includes(c.id)}
                onChange={(e) => toggle(c.id, e.target.checked)}
              />
              <span className="break-words">
                {c.label}
                {g && g.categoryIds.length > 1 && (
                  <span className="text-muted"> (groupe {groupLabel(g, categories)})</span>
                )}
              </span>
            </label>
          );
        })}
        <Button
          type="button"
          className="self-start"
          disabled={pending || checked.length < 2}
          onClick={() => apply({ kind: "merge", categoryIds: checked })}
        >
          Regrouper
        </Button>
      </fieldset>

      {confirming && (
        <div
          ref={dialog}
          role="alertdialog"
          aria-labelledby="groupes-confirmation"
          className="flex flex-col gap-3 border-2 border-l-8 border-primary border-l-accent bg-background p-4">
          <p id="groupes-confirmation" className="text-sm font-semibold">
            Le planning enregistré sera supprimé : il faudra le régénérer.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={pending} onClick={() => save(confirming, true)}>
              Supprimer le planning et changer les groupes
            </Button>
            <Button type="button" variant="neutral" disabled={pending} onClick={() => setConfirming(null)}>
              Annuler
            </Button>
          </div>
        </div>
      )}

      <p role="status" aria-live="polite" className={`min-h-5 text-sm ${message?.error ? NOTICE.inline : ""}`}>
        {pending ? "Enregistrement…" : (message?.text ?? "")}
      </p>
    </section>
  );
}
