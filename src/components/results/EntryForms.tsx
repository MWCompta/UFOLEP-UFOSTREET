"use client";

import type { CoachCard, TeamEntry } from "@/domain/scoring/match-points";
import type { ScoringRule } from "@/domain/scoring/rules";

/** Saisie d'une équipe dans le formulaire (avec l'issue du duel des coachs). */
export type FormEntry = TeamEntry & { coachDuelWon?: boolean | null };
export type FormTeam = { teamId: string; label: string };
type Patch = (teamId: string, patch: Partial<FormEntry>) => void;

export const COACH_CARD_LABELS: Record<CoachCard, string> = {
  cheh: "CHEH −1",
  coach_duel: "Duel des coachs",
  double_point: "Double point",
};

const big = "min-h-12 min-w-12 border-2 font-heading text-2xl leading-none disabled:opacity-50";
const toggle = (on: boolean) =>
  `${big} px-3 ${on ? "border-primary bg-primary text-on-primary" : "border-primary bg-background text-text"}`;

function ScoreStepper({
  team,
  entry,
  onChange,
  disabled,
}: {
  team: FormTeam;
  entry: FormEntry;
  onChange: Patch;
  disabled: boolean;
}) {
  const score = entry.score;
  const set = (v: number | undefined) => onChange(team.teamId, { score: v });
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        className={`${big} border-primary bg-background`}
        aria-label={`Retirer un point à ${team.label}`}
        disabled={disabled || score === 0}
        onClick={() => set(Math.max(0, (score ?? 0) - 1))}
      >
        −
      </button>
      <input
        type="number"
        inputMode="numeric"
        min={0}
        max={999}
        aria-label={`Score de ${team.label}`}
        className="h-12 w-16 border-2 border-primary bg-background text-center font-heading text-3xl"
        value={score ?? ""}
        disabled={disabled}
        onChange={(e) => {
          const v = e.target.value === "" ? undefined : Math.min(999, Math.max(0, Math.trunc(Number(e.target.value))));
          set(Number.isFinite(v) ? v : undefined);
        }}
      />
      <button
        type="button"
        className={`${big} border-primary bg-background`}
        aria-label={`Ajouter un point à ${team.label}`}
        disabled={disabled}
        onClick={() => set(Math.min(999, (score ?? 0) + 1))}
      >
        +
      </button>
    </div>
  );
}

function SuccessToggle({
  team,
  entry,
  onChange,
  disabled,
  labels,
}: {
  team: FormTeam;
  entry: FormEntry;
  onChange: Patch;
  disabled: boolean;
  labels: [string, string];
}) {
  return (
    <div role="group" aria-label={`Résultat de ${team.label}`} className="flex gap-2">
      {([true, false] as const).map((v, i) => (
        <button
          key={labels[i]}
          type="button"
          aria-pressed={entry.success === v}
          className={toggle(entry.success === v)}
          disabled={disabled}
          onClick={() => onChange(team.teamId, { success: v })}
        >
          {labels[i]}
        </button>
      ))}
    </div>
  );
}

function PlacePicker({
  team,
  entry,
  count,
  onChange,
  disabled,
}: {
  team: FormTeam;
  entry: FormEntry;
  count: number;
  onChange: Patch;
  disabled: boolean;
}) {
  return (
    <div role="group" aria-label={`Place de ${team.label}`} className="flex flex-wrap gap-2">
      {Array.from({ length: count }, (_, i) => i + 1).map((p) => (
        <button
          key={p}
          type="button"
          aria-pressed={entry.place === p}
          aria-label={`${team.label} : ${p === 1 ? "1re" : `${p}e`} place`}
          className={toggle(entry.place === p)}
          disabled={disabled}
          onClick={() => onChange(team.teamId, { place: p })}
        >
          {p === 1 ? "1re" : `${p}e`}
        </button>
      ))}
    </div>
  );
}

/** Champs de saisie d'une équipe selon le barème de l'atelier (spec § 6.2). */
export function TeamFields({
  rule,
  team,
  entry,
  teamCount,
  onChange,
  disabled,
}: {
  rule: ScoringRule;
  team: FormTeam;
  entry: FormEntry;
  teamCount: number;
  onChange: Patch;
  disabled: boolean;
}) {
  if (entry.forfeit) return <span className="border-2 border-primary px-2 py-1 text-sm font-semibold">Forfait</span>;
  switch (rule.type) {
    case "versus":
      return <ScoreStepper team={team} entry={entry} onChange={onChange} disabled={disabled} />;
    case "cooperation":
      return (
        <SuccessToggle
          team={team}
          entry={entry}
          onChange={onChange}
          disabled={disabled}
          labels={["Réussi", "Échoué"]}
        />
      );
    case "contract":
      return (
        <SuccessToggle
          team={team}
          entry={entry}
          onChange={onChange}
          disabled={disabled}
          labels={["Rempli", "Non rempli"]}
        />
      );
    case "winners":
      return (
        <button
          type="button"
          aria-pressed={entry.winner === true}
          aria-label={`${team.label} gagnant·e`}
          className={toggle(entry.winner === true)}
          disabled={disabled}
          onClick={() => onChange(team.teamId, { winner: !entry.winner })}
        >
          {entry.winner ? "Gagnant·e ✓" : "Gagnant·e ?"}
        </button>
      );
    case "ranking":
      return <PlacePicker team={team} entry={entry} count={teamCount} onChange={onChange} disabled={disabled} />;
  }
}

/** Cases « Forfait » par équipe. */
export function ForfeitFields({
  teams,
  entries,
  onChange,
  disabled,
}: {
  teams: FormTeam[];
  entries: Record<string, FormEntry>;
  onChange: Patch;
  disabled: boolean;
}) {
  return (
    <fieldset className="flex flex-col gap-2 border-2 border-primary/40 p-3">
      <legend className="px-1 text-sm font-semibold">Forfait</legend>
      {teams.map((t) => (
        <label key={t.teamId} className="flex min-h-11 items-center gap-3 text-base">
          <input
            type="checkbox"
            className="size-6"
            checked={entries[t.teamId]?.forfeit === true}
            disabled={disabled}
            onChange={(e) => onChange(t.teamId, { forfeit: e.target.checked })}
          />
          {t.label} forfait
        </label>
      ))}
    </fieldset>
  );
}

/** Carte coach jouée par chaque équipe (cartes restantes seulement) ; duel des coachs : case « duel gagné ». */
export function CardFields({
  teams,
  entries,
  available,
  onChange,
  disabled,
}: {
  teams: FormTeam[];
  entries: Record<string, FormEntry>;
  available: Record<string, CoachCard[]>;
  onChange: Patch;
  disabled: boolean;
}) {
  return (
    <fieldset className="flex flex-col gap-3 border-2 border-primary/40 p-3">
      <legend className="px-1 text-sm font-semibold">Cartes coachs</legend>
      {teams.map((t) => {
        const e = entries[t.teamId] ?? { teamId: t.teamId };
        const cards = available[t.teamId] ?? [];
        return (
          <div key={t.teamId} className="flex flex-col gap-2">
            <label className="flex flex-col gap-1 text-sm">
              Carte jouée par {t.label}
              <select
                className="min-h-11 border-2 border-primary bg-background px-2 text-base"
                value={e.card ?? ""}
                disabled={disabled || e.forfeit === true}
                onChange={(ev) =>
                  onChange(t.teamId, {
                    card: ev.target.value === "" ? null : (ev.target.value as CoachCard),
                    coachDuelWon: null,
                  })
                }
              >
                <option value="">Aucune</option>
                {cards.map((c) => (
                  <option key={c} value={c}>
                    {COACH_CARD_LABELS[c]}
                  </option>
                ))}
              </select>
            </label>
            {cards.length === 0 && <span className="text-xs text-muted">Plus aucune carte disponible.</span>}
            {e.card === "coach_duel" && (
              <label className="flex min-h-11 items-center gap-3 text-base">
                <input
                  type="checkbox"
                  className="size-6"
                  checked={e.coachDuelWon === true}
                  disabled={disabled}
                  onChange={(ev) => onChange(t.teamId, { coachDuelWon: ev.target.checked })}
                />
                Duel des coachs gagné par {t.label}
              </label>
            )}
          </div>
        );
      })}
    </fieldset>
  );
}
