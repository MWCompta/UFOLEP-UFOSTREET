"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { saveSchedule } from "@/app/espace/tournois/[id]/planning/actions";
import { Button } from "@/components/ui/Button";
import { capacityNotice } from "@/domain/schedule/capacity";
import { detectConflicts, roundsOf } from "@/domain/schedule/conflicts";
import { evaluateRotation } from "@/domain/schedule/quality";
import type { ScheduleDraft, TeamRef, WorkshopRef } from "@/domain/schedule/types";
import { rebuildRuptures, schedulableTeams, setDayRoundCount, type GenerateRequest } from "@/lib/schedule/build";
import { tournamentErrorMessage } from "@/lib/tournaments/errors";
import type { WorkerResponse } from "./generate.worker";
import { ScheduleWizard, type WizardTournament } from "./ScheduleWizard";
import { TimelineEditor } from "./TimelineEditor";

export type PlanningWorkspaceProps = {
  tournament: WizardTournament & { id: string };
  /** Toutes les équipes du tournoi (statuts compris), sans donnée de joueur·se. */
  teams: TeamRef[];
  workshops: WorkshopRef[];
  categories: { id: string; label: string }[];
  draft: ScheduleDraft | null;
  revision: number;
  publishedVersion: number;
  publishedAt: string | null;
  status: "draft" | "published" | "none";
};

type SaveState =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "saved"; revision: number }
  | { kind: "error"; message: string }
  | { kind: "stale" };

const STALE_MESSAGE = "Le planning a été modifié ailleurs, rechargez la page.";

const publishedFormat = new Intl.DateTimeFormat("fr-FR", {
  dateStyle: "long",
  timeStyle: "short",
  timeZone: "Europe/Paris",
});

/**
 * Onglet Planning : assistant → génération (Web Worker) → déroulé éditable →
 * enregistrement contrôlé par révision. Toute la génération reste dans le
 * navigateur.
 */
export function PlanningWorkspace(props: PlanningWorkspaceProps) {
  const { tournament, workshops, categories } = props;
  // Équipes à planifier : confirmées, présentes, et forfaits déjà au planning enregistré.
  const teams = useMemo(() => schedulableTeams(props.teams, props.draft), [props.teams, props.draft]);
  const previouslyScheduledTeamIds = useMemo(
    () => [...new Set(props.draft?.matches.flatMap((m) => m.teams.map((t) => t.teamId)) ?? [])],
    [props.draft],
  );

  const [draft, setDraft] = useState<ScheduleDraft | null>(props.draft);
  const [mode, setMode] = useState<"wizard" | "editor">(props.draft ? "editor" : "wizard");
  const [revision, setRevision] = useState(props.revision);
  const [dirty, setDirty] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [save, setSave] = useState<SaveState>({ kind: "idle" });
  const [copied, setCopied] = useState(false);
  const workerRef = useRef<Worker | null>(null);

  useEffect(() => () => workerRef.current?.terminate(), []);

  // Une saisie non enregistrée n'est pas perdue sans avertissement.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function edit(next: ScheduleDraft) {
    setDraft(rebuildRuptures(next, teams).draft);
    setDirty(true);
    if (save.kind === "saved" || save.kind === "error") setSave({ kind: "idle" });
  }

  function generate(answers: ScheduleDraft) {
    workerRef.current?.terminate();
    setGenerating(true);
    setGenerationError(null);
    const worker = new Worker(new URL("./generate.worker.ts", import.meta.url));
    workerRef.current = worker;
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      worker.terminate();
      workerRef.current = null;
      setGenerating(false);
      const response = event.data;
      if (!response.ok) {
        setGenerationError(tournamentErrorMessage(response.code === "NO_ROTATION_WORKSHOP" ? response.code : "GENERATION_FAILED"));
        return;
      }
      setDraft({ ...answers, matches: response.result.matches });
      setTruncated(response.result.truncated);
      setDirty(true);
      setSave({ kind: "idle" });
      setMode("editor");
    };
    worker.onerror = () => {
      worker.terminate();
      workerRef.current = null;
      setGenerating(false);
      setGenerationError(tournamentErrorMessage("GENERATION_FAILED"));
    };
    const request: GenerateRequest = { draft: answers, teams, workshops };
    worker.postMessage(request);
  }

  function cancelGeneration() {
    workerRef.current?.terminate();
    workerRef.current = null;
    setGenerating(false);
  }

  const conflicts = useMemo(
    () => (draft ? detectConflicts(draft, { teams: props.teams, workshops, previouslyScheduledTeamIds }) : []),
    [draft, props.teams, workshops, previouslyScheduledTeamIds],
  );
  const blocking = conflicts.filter((c) => c.level === "blocking");
  const overruns = useMemo(() => (draft ? rebuildRuptures(draft, teams).overruns : []), [draft, teams]);

  async function onSave() {
    if (!draft || blocking.length > 0) return;
    setSave({ kind: "saving" });
    setCopied(false);
    const result = await saveSchedule(tournament.id, revision, draft);
    if (result.ok) {
      setRevision(result.revision);
      setDirty(false);
      setSave({ kind: "saved", revision: result.revision });
    } else if (result.code === "SCHEDULE_STALE") {
      setSave({ kind: "stale" });
    } else {
      setSave({ kind: "error", message: result.message });
    }
  }

  async function copyDraft() {
    if (!draft) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(draft, null, 2));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  const statusLine =
    save.kind === "saved"
      ? `Enregistré (révision ${save.revision}).`
      : dirty
        ? "Modifications non enregistrées."
        : props.status === "none"
          ? "Aucun planning enregistré."
          : props.status === "published"
            ? `Enregistré (révision ${revision}), identique à la version publiée.`
            : `Enregistré (révision ${revision}).`;

  if (mode === "wizard" || !draft) {
    return (
      <div className="flex flex-col gap-3">
        <ScheduleWizard
          tournament={tournament}
          teams={teams}
          workshops={workshops}
          categories={categories}
          initial={draft}
          generating={generating}
          onGenerate={generate}
          onCancel={draft ? () => setMode("editor") : undefined}
        />
        <GenerationStatus generating={generating} error={generationError} onCancel={cancelGeneration} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="planning-etat" className="flex flex-col gap-2 rounded border border-muted bg-surface p-3">
        <h2 id="planning-etat" className="font-heading text-xl">
          Planning
        </h2>
        <p className="text-sm" role="status">
          {statusLine}
          {props.publishedAt
            ? ` Version publiée : ${props.publishedVersion} (${publishedFormat.format(new Date(props.publishedAt))}).`
            : " Non publié."}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={onSave} disabled={save.kind === "saving" || blocking.length > 0 || generating}>
            {save.kind === "saving" ? "Enregistrement…" : "Enregistrer"}
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={generating}
            onClick={() => {
              if (window.confirm("Régénérer remplace la rotation et les ruptures actuelles. Continuer ?")) setMode("wizard");
            }}
          >
            Modifier les réponses et régénérer
          </Button>
        </div>
        {blocking.length > 0 && (
          <div role="alert" className="text-sm">
            <p className="font-semibold">Enregistrement impossible tant que ces problèmes demeurent :</p>
            <ul className="list-disc pl-5">
              {blocking.slice(0, 10).map((c, i) => (
                <li key={i}>{c.message}</li>
              ))}
            </ul>
            {blocking.length > 10 && <p>… et {blocking.length - 10} autre(s).</p>}
          </div>
        )}
        {save.kind === "error" && (
          <p role="alert" className="text-sm font-semibold">
            {save.message}
          </p>
        )}
        {save.kind === "stale" && (
          <div role="alert" className="flex flex-col gap-2 text-sm">
            <p className="font-semibold">{STALE_MESSAGE}</p>
            <p>Votre saisie est conservée sur cette page : copiez-la avant de recharger si vous voulez la garder.</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="secondary" onClick={copyDraft}>
                Copier ma saisie
              </Button>
              <Button type="button" variant="secondary" onClick={() => window.location.reload()}>
                Recharger la page
              </Button>
            </div>
            {copied && <p role="status">Saisie copiée dans le presse-papiers.</p>}
            <details>
              <summary className="cursor-pointer">Afficher ma saisie (texte à copier)</summary>
              <textarea
                readOnly
                aria-label="Saisie locale du planning"
                className="mt-2 h-40 w-full rounded border border-muted bg-surface p-2 font-mono text-xs"
                value={JSON.stringify(draft, null, 2)}
              />
            </details>
          </div>
        )}
      </section>

      <QualityReport draft={draft} teams={teams} workshops={workshops} truncated={truncated} />

      <GenerationStatus generating={generating} error={generationError} onCancel={cancelGeneration} />

      <section aria-labelledby="deroule-titre" className="flex flex-col gap-3">
        <h2 id="deroule-titre" className="font-heading text-xl">
          Déroulé
        </h2>
        <TimelineEditor
          draft={draft}
          startsOn={tournament.startsOn}
          endsOn={tournament.endsOn}
          teams={teams}
          workshops={workshops}
          categories={categories}
          overruns={overruns}
          onChange={edit}
          onRemoveRounds={(dayIndex, roundCount) => {
            if (!window.confirm("Retirer des tours régénère la rotation (même graine). Continuer ?")) return;
            generate(setDayRoundCount(draft, dayIndex, roundCount));
          }}
        />
      </section>
    </div>
  );
}

function GenerationStatus({
  generating,
  error,
  onCancel,
}: {
  generating: boolean;
  error: string | null;
  onCancel: () => void;
}) {
  return (
    <div aria-live="polite">
      {generating && (
        <div role="status" className="flex flex-wrap items-center gap-2 rounded border border-primary bg-surface p-3 text-sm">
          <span>Génération… (quelques secondes)</span>
          <Button type="button" variant="danger" onClick={onCancel}>
            Annuler
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="rounded border border-primary bg-surface p-3 text-sm font-semibold">
          {error}
        </p>
      )}
    </div>
  );
}

/** Rapport de qualité de la rotation (calcul léger, refait à chaque modification). */
function QualityReport({
  draft,
  teams,
  workshops,
  truncated,
}: {
  draft: ScheduleDraft;
  teams: TeamRef[];
  workshops: WorkshopRef[];
  truncated: boolean;
}) {
  const rounds = roundsOf(draft);
  const rotation = draft.matches.filter((m) => m.phase === "rotation");
  if (rounds.length === 0) {
    return (
      <section aria-labelledby="qualite-titre" className="rounded border border-muted p-3 text-sm">
        <h2 id="qualite-titre" className="font-heading text-xl">
          Rapport de qualité
        </h2>
        <p>Aucun tour de rotation : le planning ne contient que des temps forts.</p>
      </section>
    );
  }
  const report = evaluateRotation(rotation, { rounds, teams, workshops });
  const capacity = workshops.some((w) => w.inRotation)
    ? capacityNotice({ rounds, teams, workshops, oddTeamMode: draft.settings.oddTeamMode })
    : null;
  const rows: [string, string][] = [
    ["Adversaires rencontrés deux fois", String(report.repeatedPairs)],
    ["Passages par atelier (min – max)", `${report.visitsMin} – ${report.visitsMax}`],
    ["Ateliers non visités (équipe × atelier)", String(report.unvisited.length)],
    ["Tours au repos par équipe (min – max)", `${report.restsMin} – ${report.restsMax}`],
    ["Équipes au repos sur un même tour (au plus)", String(report.restsPerRound)],
  ];
  return (
    <section aria-labelledby="qualite-titre" className="flex flex-col gap-2 rounded border border-muted p-3 text-sm">
      <h2 id="qualite-titre" className="font-heading text-xl">
        Rapport de qualité
      </h2>
      {truncated && (
        <p role="alert" className="font-semibold">
          Génération interrompue (temps limite), résultat partiel.
        </p>
      )}
      <table className="w-full max-w-xl">
        <caption className="sr-only">Indicateurs de la rotation</caption>
        <tbody>
          {rows.map(([label, value]) => (
            <tr key={label}>
              <th scope="row" className="py-1 pr-2 text-left font-normal">
                {label}
              </th>
              <td className="py-1 font-semibold">{value}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {capacity && capacity.restingPerRound > 0 && (
        <p>
          Capacité : {capacity.restingPerRound} équipe{capacity.restingPerRound > 1 ? "s" : ""} au repos par tour (pas assez
          d&apos;ateliers pour toutes les équipes).
        </p>
      )}
      {capacity?.workshopsUnreachable && <p>Certains ateliers ne seront pas visités par toutes les équipes.</p>}
      {report.hardViolations.length > 0 && (
        <div role="alert">
          <p className="font-semibold">Règles non respectées :</p>
          <ul className="list-disc pl-5">
            {report.hardViolations.map((v, i) => (
              <li key={i}>{v}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
