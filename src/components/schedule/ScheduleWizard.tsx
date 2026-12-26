"use client";

import { useEffect, useRef, useState } from "react";
import { NOTICE } from "@/components/espace/TournamentFlash";
import { Button } from "@/components/ui/Button";
import { checkClass, Field, TextInput } from "@/components/ui/Field";
import { SectionTitle } from "@/components/ui/SectionTitle";
import { capacityNotice } from "@/domain/schedule/capacity";
import type { PlayGroup } from "@/domain/schedule/groups";
import { roundsOf } from "@/domain/schedule/conflicts";
import { buildDays, scenarioAvailable } from "@/domain/schedule/scenarios";
import { computeTimeline, defaultRoundMinutes } from "@/domain/schedule/timeline";
import type {
  Scenario,
  ScheduleBreak,
  ScheduleDay,
  ScheduleDraft,
  TeamRef,
  WorkshopRef,
} from "@/domain/schedule/types";
import { defaultBreaks, hasOddGroup, normalizeBreaks, setDayRoundCount } from "@/lib/schedule/build";
import { allGroups, dayCategoriesLabel, expandGroupDays } from "@/lib/tournaments/play-groups";
import { BreaksEditor, formatDay, hhmm } from "./TimelineEditor";

export const SCENARIOS: { id: Scenario; title: string; description: string }[] = [
  {
    id: "single_day",
    title: "Une seule journée",
    description: "Toute la rotation se joue le même jour.",
  },
  {
    id: "split_two_days",
    title: "Rotation répartie sur 2 jours",
    description: "Une seule rotation coupée en deux (ex. 12 tours = 6 le samedi + 6 le dimanche).",
  },
  {
    id: "rotation_then_finals",
    title: "Rotation le jour 1, temps forts le jour 2",
    description: "Toute la rotation le premier jour ; ruptures, shows et phase finale le jour 2.",
  },
  {
    id: "category_per_day",
    title: "Une catégorie par jour",
    description: "Ex. 11-14 ans le samedi, 15-17 ans le dimanche, mêmes ateliers.",
  },
  {
    id: "full_each_day",
    title: "Rotation complète chaque jour",
    description:
      "Chaque équipe fait le tour des ateliers chaque jour, sans retrouver un adversaire de la veille si possible.",
  },
];

export type WizardTournament = {
  startsOn: string;
  endsOn: string;
  ruptures: number;
  storyChallenge: boolean;
};

type Step = "days" | "hours" | "rounds" | "breaks" | "odd";

const STEP_TITLES: Record<Step, string> = {
  days: "Jours et scénario",
  hours: "Horaires de chaque jour",
  rounds: "Durée et nombre de tours",
  breaks: "Ruptures et temps forts",
  odd: "Nombre impair d'équipes",
};

function tournamentDays(startsOn: string, endsOn: string): number {
  const ms = Date.parse(`${endsOn}T00:00:00Z`) - Date.parse(`${startsOn}T00:00:00Z`);
  return Math.max(1, Math.round(ms / 86400000) + 1);
}

/** Graine aléatoire (enregistrée avec le planning : une génération est rejouable). */
export function randomSeed(): number {
  return Math.floor(Math.random() * 2 ** 31);
}

/**
 * Assistant avant génération (spec §6.0) : une question par écran, valeurs
 * proposées. Les étapes sans objet sont sautées (jours si le tournoi dure un
 * jour, nombre impair si aucune catégorie n'a un effectif impair).
 */
export function ScheduleWizard({
  tournament,
  teams,
  workshops,
  categories,
  groups = [],
  initial,
  generating,
  onGenerate,
  onCancel,
}: {
  tournament: WizardTournament;
  /** Équipes à planifier. */
  teams: TeamRef[];
  workshops: WorkshopRef[];
  categories: { id: string; label: string }[];
  /** Groupes fusionnés (une catégorie absente forme un groupe seul de même identifiant). */
  groups?: PlayGroup[];
  /** Réponses précédentes (planning existant), sinon valeurs proposées. */
  initial: ScheduleDraft | null;
  generating: boolean;
  /** Réponses complètes (sans rencontres), graine comprise. */
  onGenerate: (answers: ScheduleDraft) => void;
  onCancel?: () => void;
}) {
  const nDays = tournamentDays(tournament.startsOn, tournament.endsOn);
  const rotationCount = workshops.filter((w) => w.inRotation).length;
  // « Une catégorie par jour » : le choix porte sur les groupes ; une journée reçoit
  // toutes les catégories de ses groupes (les catégories d'un groupe jouent les mêmes jours).
  const groupIds = allGroups(categories, groups).map((g) => g.id);

  const daysFor = (scenario: Scenario): ScheduleDay[] =>
    expandGroupDays(
      buildDays(scenario, {
        startsOn: tournament.startsOn,
        endsOn: tournament.endsOn,
        categoryIds: groupIds,
        rotationWorkshops: rotationCount,
      }),
      categories,
      groups,
    );
  const breaksFor = (scenario: Scenario, days: ScheduleDay[]): ScheduleBreak[] =>
    defaultBreaks({
      days,
      workshops,
      ruptures: tournament.ruptures,
      storyChallenge: tournament.storyChallenge,
      scenario,
    });

  const [answers, setAnswers] = useState<ScheduleDraft>(() => {
    if (initial) return { ...initial, matches: [] };
    const scenario: Scenario = nDays > 1 ? "split_two_days" : "single_day";
    const days = daysFor(scenario);
    return {
      settings: { scenario, oddTeamMode: "bye", seed: 0 },
      roundMinutes: defaultRoundMinutes(workshops),
      days,
      breaks: breaksFor(scenario, days),
      matches: [],
    };
  });

  const steps: Step[] = [
    ...(nDays > 1 ? (["days"] as const) : []),
    "hours",
    "rounds",
    "breaks",
    ...(hasOddGroup(teams) ? (["odd"] as const) : []),
  ];
  const [index, setIndex] = useState(0);
  const step = steps[Math.min(index, steps.length - 1)];
  const isLast = index >= steps.length - 1;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);
  useEffect(() => {
    // Accessibilité : le titre de l'écran reçoit le focus à chaque changement d'étape.
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    headingRef.current?.focus();
  }, [index]);

  const setScenario = (scenario: Scenario) => {
    const days = daysFor(scenario);
    setAnswers((a) => ({ ...a, settings: { ...a.settings, scenario }, days, breaks: breaksFor(scenario, days) }));
  };
  const setDay = (dayIndex: number, patch: Partial<ScheduleDay>) =>
    setAnswers((a) => ({ ...a, days: a.days.map((d) => (d.dayIndex === dayIndex ? { ...d, ...patch } : d)) }));

  const timeline = computeTimeline(answers);
  const endOf = (dayIndex: number) => {
    const entries = timeline.filter((e) => e.dayIndex === dayIndex);
    return entries.length ? hhmm(entries[entries.length - 1].end) : null;
  };
  const rounds = roundsOf(answers);
  const capacity =
    rounds.length > 0 && rotationCount > 0
      ? capacityNotice({ rounds, teams, workshops, oddTeamMode: answers.settings.oddTeamMode })
      : null;
  const trioPossible = workshops.some((w) => w.inRotation && w.ruleType !== "versus");

  function generate() {
    onGenerate({
      ...answers,
      settings: { ...answers.settings, seed: randomSeed() },
      breaks: normalizeBreaks(answers.days, answers.breaks),
      matches: [],
    });
  }

  return (
    <section aria-labelledby="assistant-titre" className="panel flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <SectionTitle id="assistant-titre">Assistant de planning</SectionTitle>
        <p className="text-sm text-muted" aria-live="polite">
          Étape {index + 1} sur {steps.length}
        </p>
      </div>
      <ol className="flex flex-wrap gap-2 text-xs" aria-label="Étapes de l'assistant">
        {steps.map((s, i) => (
          <li
            key={s}
            aria-current={i === index ? "step" : undefined}
            className={`border-2 border-primary px-2 pt-1.5 pb-1 font-heading text-base leading-none tracking-wide ${i === index ? "bg-primary text-secondary" : "bg-background text-text"}`}
          >
            {i + 1}. {STEP_TITLES[s]}
          </li>
        ))}
      </ol>

      <h3
        ref={headingRef}
        tabIndex={-1}
        className="font-heading text-2xl leading-none tracking-wide focus:outline-2 focus:outline-primary"
      >
        {STEP_TITLES[step]}
      </h3>

      {step === "days" && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm">
            Le tournoi dure {nDays} jours. Sur combien de jours se joue la phase de rotation, et comment ?
          </legend>
          <div className="grid gap-2 md:grid-cols-2">
            {SCENARIOS.map((s) => {
              const available = scenarioAvailable(s.id, nDays, groupIds.length);
              const checked = answers.settings.scenario === s.id;
              return (
                <label
                  key={s.id}
                  className={`flex cursor-pointer gap-3 border-2 border-primary p-3 ${checked ? "bg-secondary text-on-secondary" : "bg-background"} ${
                    available ? "" : "cursor-not-allowed opacity-60"
                  }`}
                >
                  <input
                    type="radio"
                    name="scenario"
                    value={s.id}
                    checked={checked}
                    disabled={!available}
                    onChange={() => setScenario(s.id)}
                    className={`mt-0.5 ${checkClass}`}
                  />
                  <span className="flex flex-col">
                    <span className="font-heading text-xl leading-none tracking-wide">{s.title}</span>
                    <span className="text-sm">{s.description}</span>
                    {!available && (
                      <span className="text-xs text-muted">
                        {groupIds.length < categories.length
                          ? "Il faut au moins deux groupes de catégories qui jouent séparément."
                          : "Il faut au moins deux catégories."}
                      </span>
                    )}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
      )}

      {step === "hours" && (
        <div className="flex flex-col gap-3">
          {answers.days.map((d) => (
            <fieldset key={d.dayIndex} className="grid gap-3 border-2 border-primary bg-background p-3 md:grid-cols-2">
              <legend className="px-1 font-heading text-xl leading-none tracking-wide">
                Jour {d.dayIndex} — {formatDay(d.date)}
                {d.categoryIds ? ` (${dayCategoriesLabel(d.categoryIds, categories, groups)})` : ""}
              </legend>
              <Field label="Heure de début">
                <TextInput
                  type="time"
                  required
                  value={d.startTime}
                  onChange={(e) => e.target.value && setDay(d.dayIndex, { startTime: e.target.value })}
                />
              </Field>
              <Field label="Heure de fin souhaitée" hint="Facultatif : une alerte signale un dépassement.">
                <TextInput
                  type="time"
                  value={d.targetEndTime ?? ""}
                  onChange={(e) => setDay(d.dayIndex, { targetEndTime: e.target.value || null })}
                />
              </Field>
            </fieldset>
          ))}
        </div>
      )}

      {step === "rounds" && (
        <div className="flex flex-col gap-3">
          <div className="max-w-xs">
            <Field
              label="Durée d'un tour (minutes)"
              hint={`Proposée : ${defaultRoundMinutes(workshops)} min (atelier en rotation le plus long + 2 min de changement).`}
            >
              <TextInput
                type="number"
                min={1}
                max={240}
                value={answers.roundMinutes}
                onChange={(e) => {
                  const n = Number.parseInt(e.target.value, 10);
                  if (Number.isFinite(n)) setAnswers((a) => ({ ...a, roundMinutes: Math.min(240, Math.max(1, n)) }));
                }}
              />
            </Field>
          </div>
          {answers.days.map((d) => (
            <div key={d.dayIndex} className="grid items-end gap-2 md:grid-cols-2">
              <Field
                label={`Nombre de tours — jour ${d.dayIndex} (${formatDay(d.date)})`}
                hint={`${rotationCount} atelier${rotationCount > 1 ? "s" : ""} en rotation.`}
              >
                <TextInput
                  type="number"
                  min={0}
                  max={100}
                  value={d.roundCount}
                  onChange={(e) => {
                    const n = Number.parseInt(e.target.value, 10);
                    if (Number.isFinite(n))
                      setAnswers((a) => ({ ...setDayRoundCount(a, d.dayIndex, Math.min(100, Math.max(0, n))) }));
                  }}
                />
              </Field>
              <p className="pb-2 text-sm">
                Fin prévue : <strong>{endOf(d.dayIndex) ?? d.startTime}</strong>
                {d.targetEndTime ? ` (souhaitée : ${d.targetEndTime})` : ""}
              </p>
            </div>
          ))}
          <CapacityNotice rotationCount={rotationCount} capacity={capacity} />
        </div>
      )}

      {step === "breaks" && (
        <BreaksEditor
          days={answers.days}
          breaks={answers.breaks}
          workshops={workshops}
          onChange={(breaks) => setAnswers((a) => ({ ...a, breaks }))}
        />
      )}

      {step === "odd" && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm">Une catégorie a un nombre impair d&apos;équipes. À chaque tour :</legend>
          <label className="flex min-h-11 items-start gap-3 border-2 border-primary bg-background p-3 has-checked:bg-secondary has-checked:text-on-secondary has-disabled:opacity-60">
            <input
              type="radio"
              className={`mt-0.5 ${checkClass}`}
              name="oddTeamMode"
              checked={answers.settings.oddTeamMode === "bye"}
              onChange={() => setAnswers((a) => ({ ...a, settings: { ...a.settings, oddTeamMode: "bye" } }))}
            />
            <span>Une équipe est au repos (repos répartis équitablement)</span>
          </label>
          <label className="flex min-h-11 items-start gap-3 border-2 border-primary bg-background p-3 has-checked:bg-secondary has-checked:text-on-secondary has-disabled:opacity-60">
            <input
              type="radio"
              className={`mt-0.5 ${checkClass}`}
              name="oddTeamMode"
              disabled={!trioPossible}
              checked={answers.settings.oddTeamMode === "trio"}
              onChange={() => setAnswers((a) => ({ ...a, settings: { ...a.settings, oddTeamMode: "trio" } }))}
            />
            <span>
              Une rencontre à trois sur un atelier compatible (classement, coopération, gagnant·es, défi)
              {!trioPossible && (
                <span className="block text-xs text-muted">Aucun atelier en rotation ne le permet.</span>
              )}
            </span>
          </label>
        </fieldset>
      )}

      {isLast && <CapacityNotice rotationCount={rotationCount} capacity={capacity} />}

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="neutral"
          disabled={index === 0 || generating}
          onClick={() => setIndex((i) => i - 1)}
        >
          Précédent
        </Button>
        {isLast ? (
          <Button type="button" disabled={generating} onClick={generate}>
            {generating ? "Génération…" : "Générer"}
          </Button>
        ) : (
          <Button type="button" onClick={() => setIndex((i) => i + 1)}>
            Suivant
          </Button>
        )}
        {onCancel && (
          <Button type="button" variant="danger" disabled={generating} onClick={onCancel}>
            Revenir au planning sans régénérer
          </Button>
        )}
      </div>
    </section>
  );
}

function CapacityNotice({
  rotationCount,
  capacity,
}: {
  rotationCount: number;
  capacity: { restingPerRound: number; workshopsUnreachable: boolean } | null;
}) {
  const notes: string[] = [];
  if (rotationCount === 0)
    notes.push(
      "Aucun atelier n'est en rotation : cochez « En rotation » sur au moins un atelier dans l'onglet Ateliers.",
    );
  if (capacity && capacity.restingPerRound > 0)
    notes.push(
      `${capacity.restingPerRound} équipe${capacity.restingPerRound > 1 ? "s" : ""} au repos par tour (pas assez d'ateliers pour toutes les équipes) ; les repos seront équilibrés.`,
    );
  if (capacity?.workshopsUnreachable) notes.push("Certains ateliers ne seront pas visités par toutes les équipes.");
  if (notes.length === 0) return null;
  return (
    <div role="status" className={NOTICE.info}>
      <ul className="flex list-disc flex-col gap-1 pl-5">
        {notes.map((n) => (
          <li key={n}>{n}</li>
        ))}
      </ul>
    </div>
  );
}
