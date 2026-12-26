"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/Button";
import { groupLabel, type PlayGroup } from "@/domain/schedule/groups";
import type { Absence } from "@/domain/schedule/rest";
import type { ScheduleDraft, TeamRef } from "@/domain/schedule/types";
import { teamStatusLabel } from "@/domain/tournament/team-status";
import { categoryRoundCount, type RestPlan } from "@/lib/schedule/rest-plan";
import { tournamentErrorMessage } from "@/lib/tournaments/errors";

export const RECALCULATE_LABEL = "Recalculer la suite du planning";

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/** « 1 équipe ajoutée, 2 forfaits » : résumé des changements du bandeau. */
export function changeSummary(plan: Pick<RestPlan, "added" | "removed" | "returned">): string {
  const forfeits = plan.removed.filter((t) => t.status === "forfeit").length;
  const others = plan.removed.length - forfeits;
  return [
    plan.added.length > 0 && plural(plan.added.length, "équipe ajoutée", "équipes ajoutées"),
    forfeits > 0 && plural(forfeits, "forfait", "forfaits"),
    others > 0 && plural(others, "équipe retirée", "équipes retirées"),
    plan.returned.length > 0 && plural(plan.returned.length, "équipe revenue", "équipes revenues"),
  ]
    .filter(Boolean)
    .join(", ");
}

/** « Les tours 5 à 8 vont changer… » */
export function roundsSentence(fromRound: number, totalRounds: number): string {
  const rounds =
    fromRound >= totalRounds
      ? `Le tour ${totalRounds} va changer`
      : fromRound === 1
        ? "Tous les tours vont changer"
        : `Les tours ${fromRound} à ${totalRounds} vont changer`;
  return `${rounds} pour toutes les équipes : prévenez-les (écran, annonce).`;
}

/**
 * Équipe revenue au tour `fromRound` : tours sans point depuis son départ
 * (absence ouverte enregistrée), sinon simple reprise.
 */
export function returnedSentence(fromRound: number, absences: Absence[] | undefined): string {
  const open = absences?.find(([from, to]) => to === null && from < fromRound);
  if (!open) return `rejoue à partir du tour ${fromRound}.`;
  const [from] = open;
  const rounds = from === fromRound - 1 ? `le tour ${from}` : `les tours ${from} à ${fromRound - 1}`;
  return `revient au tour ${fromRound} : aucun point pour ${rounds}.`;
}

/** Bouton du recalcul ; désactivé avec son explication quand tous les tours ont commencé. */
export function RecalculateButton({
  plan,
  busy,
  onClick,
  variant = "primary",
}: {
  plan: RestPlan;
  busy: boolean;
  onClick: () => void;
  variant?: "primary" | "secondary";
}) {
  const nothing = plan.fromRound === null;
  return (
    <div className="flex flex-col gap-1">
      <Button type="button" variant={variant} className="w-full sm:w-fit" disabled={busy || nothing} onClick={onClick}>
        {RECALCULATE_LABEL}
      </Button>
      {nothing && <p className="text-xs text-muted">{tournamentErrorMessage("SCHEDULE_NOTHING_TO_RECALCULATE")}</p>}
    </div>
  );
}

/** Bandeau : la liste des équipes du calcul diffère de celle du planning enregistré. */
export function RestBanner({
  plan,
  busy,
  onRecalculate,
}: {
  plan: RestPlan;
  busy: boolean;
  onRecalculate: () => void;
}) {
  return (
    <section
      aria-labelledby="recalcul-bandeau"
      className="flex min-w-0 flex-col items-start gap-3 border-2 border-l-8 border-primary border-l-accent bg-background p-4 text-sm"
    >
      <p id="recalcul-bandeau" className="font-semibold break-words">
        La liste des équipes a changé depuis le planning : {changeSummary(plan)}.
      </p>
      <RecalculateButton plan={plan} busy={busy} onClick={onRecalculate} />
    </section>
  );
}

/** Fenêtre de confirmation du recalcul (spec § 5.5). */
export function RestConfirmation({
  plan,
  saved,
  teams,
  categories,
  groups = [],
  absences,
  dirty,
  onCancel,
  onConfirm,
}: {
  plan: RestPlan;
  saved: ScheduleDraft;
  /** Toutes les équipes du tournoi. */
  teams: TeamRef[];
  /** Absences enregistrées (`teams.schedule_absences`). */
  absences: Record<string, Absence[]>;
  categories: { id: string; label: string }[];
  /** Groupes fusionnés (une catégorie absente forme un groupe seul de même identifiant). */
  groups?: PlayGroup[];
  dirty: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    // Pas de close() au démontage : en développement, le double montage de StrictMode ferait arriver
    // l’événement « close » après la réouverture et fermerait le dialogue (le nœud retiré du DOM
    // quitte de lui-même la couche supérieure).
  }, []);

  const fromRound = plan.fromRound ?? 1;
  const categoryLabel = new Map(categories.map((c) => [c.id, c.label]));
  const teamById = new Map(teams.map((t) => [t.id, t]));
  const name = (t: TeamRef) => (t.number !== null ? `n° ${t.number} ${t.name}` : t.name);
  const withCategory = (t: TeamRef) => `${name(t)} (${categoryLabel.get(t.categoryId) ?? "catégorie inconnue"})`;
  const where = (f: RestPlan["lostForfeits"][number]) =>
    f.phase === "rotation"
      ? `tour ${f.round}`
      : `bloc « ${(f.breakIndex !== null && saved.breaks[f.breakIndex]?.label) || "rupture"} »`;

  return (
    <dialog
      ref={ref}
      aria-labelledby="recalcul-titre"
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      className="panel m-auto w-[calc(100%-1.5rem)] max-w-lg p-0 text-sm text-current backdrop:bg-black/50"
    >
      <div className="flex max-h-[90vh] min-w-0 flex-col gap-3 overflow-y-auto p-4 break-words">
        <h2 id="recalcul-titre" className="font-heading text-3xl leading-none">
          {RECALCULATE_LABEL}
        </h2>
        <p>{roundsSentence(fromRound, plan.totalRounds)}</p>
        {dirty && <p className="font-semibold">Vos modifications non enregistrées seront remplacées.</p>}
        {plan.added.length > 0 && (
          <div>
            <p className="font-semibold">Équipes ajoutées :</p>
            <ul className="list-disc pl-5">
              {plan.added.map((t) => {
                const total = categoryRoundCount(saved, t.categoryId);
                const left = categoryRoundCount(saved, t.categoryId, fromRound);
                return (
                  <li key={t.id}>
                    {withCategory(t)}
                    {fromRound > 1 && ` : jouera ${left} tours sur ${total}, part avec un handicap au classement.`}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {plan.returned.length > 0 && (
          <div>
            <p className="font-semibold">Équipes revenues :</p>
            <ul className="list-disc pl-5">
              {plan.returned.map((t) => (
                <li key={t.id}>
                  {withCategory(t)} : {returnedSentence(fromRound, absences[t.id])}
                </li>
              ))}
            </ul>
          </div>
        )}
        {plan.removed.length > 0 && (
          <div>
            <p className="font-semibold">Équipes retirées des tours suivants :</p>
            <ul className="list-disc pl-5">
              {plan.removed.map((t) => (
                <li key={t.id}>
                  {withCategory(t)} : {teamStatusLabel(t.status).toLowerCase()}.
                </li>
              ))}
            </ul>
          </div>
        )}
        {plan.alone.map((t) => (
          <p key={t.id}>⚠ {name(t)} est seule dans sa catégorie : aucune rencontre possible.</p>
        ))}
        {plan.qualifiedTouched.map((id) => {
          const group = groups.find((g) => g.id === id);
          return (
            <p key={id}>
              {group
                ? `⚠ Le groupe ${groupLabel(group, categories)} a une catégorie qualifiée pour la phase finale : il ne change pas.`
                : `⚠ La catégorie ${categoryLabel.get(id) ?? "inconnue"} est qualifiée pour la phase finale : elle ne change pas.`}
            </p>
          );
        })}
        {plan.lostForfeits.length > 0 && (
          <div>
            <p className="font-semibold">⚠ Forfaits déclarés d&apos;avance qui disparaissent avec leur rencontre :</p>
            <ul className="list-disc pl-5">
              {plan.lostForfeits.map((f, i) => {
                const t = teamById.get(f.teamId);
                return (
                  <li key={i}>
                    {t ? name(t) : "Équipe inconnue"}, {where(f)}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="neutral" onClick={onCancel}>
            Annuler
          </Button>
          <Button type="button" onClick={onConfirm}>
            Recalculer
          </Button>
        </div>
      </div>
    </dialog>
  );
}
