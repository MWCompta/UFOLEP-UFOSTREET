"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { publishSchedule, saveSchedule, unpublishSchedule } from "@/app/espace/tournois/[id]/planning/actions";
import { Button } from "@/components/ui/Button";
import { detectConflicts } from "@/domain/schedule/conflicts";
import { applyEdit, createHistory, redo, undo, type History } from "@/domain/schedule/edits";
import { buildSnapshot } from "@/domain/schedule/snapshot";
import type { PlannedMatch, ScheduleDraft, TeamRef, WorkshopRef } from "@/domain/schedule/types";
import {
  rebuildRuptures,
  ruptureOverruns,
  schedulableTeams,
  setDayRoundCount,
  unchangedRotation,
} from "@/lib/schedule/build";
import type { GenerateRequest } from "@/lib/schedule/generate";
import { clearLocalDraft, readLocalDraft, sessionStore, writeLocalDraft } from "@/lib/schedule/local-draft";
import { tournamentErrorMessage } from "@/lib/tournaments/errors";
import type { WorkerResponse } from "./generate.worker";
import { PlanningDocuments } from "./PlanningDocuments";
import { QualityPanel } from "./QualityPanel";
import { RotationGrid } from "./RotationGrid";
import { ScheduleWizard, type WizardTournament } from "./ScheduleWizard";
import { TimelineEditor } from "./TimelineEditor";

export type PlanningWorkspaceProps = {
  tournament: WizardTournament & { id: string; name: string; slug: string; status: string };
  /** Toutes les équipes du tournoi (statuts compris), sans donnée de joueur·se. */
  teams: TeamRef[];
  workshops: WorkshopRef[];
  categories: { id: string; label: string }[];
  draft: ScheduleDraft | null;
  revision: number;
  publishedVersion: number;
  publishedAt: string | null;
  publishedRevision: number | null;
  status: "draft" | "published" | "none";
};

/** Version en ligne : numéro, date, révision enregistrée qu'elle reproduit. */
type Publication = { version: number; at: string; revision: number } | null;

type PublishState = { kind: "idle" } | { kind: "busy" } | { kind: "error"; message: string };

type SaveState =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "saved"; revision: number }
  | { kind: "error"; message: string }
  | { kind: "stale" };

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

  // Historique de session (annuler / rétablir) ; brouillon enregistré pour savoir s'il reste des modifications.
  const [history, setHistory] = useState<History | null>(props.draft ? createHistory(props.draft) : null);
  const [savedDraft, setSavedDraft] = useState<ScheduleDraft | null>(props.draft);
  const draft = history?.present ?? null;
  const dirty = draft !== savedDraft;
  const [mode, setMode] = useState<"wizard" | "editor">(props.draft ? "editor" : "wizard");
  const [revision, setRevision] = useState(props.revision);
  const [publication, setPublication] = useState<Publication>(
    props.publishedAt !== null && props.publishedRevision !== null
      ? { version: props.publishedVersion, at: props.publishedAt, revision: props.publishedRevision }
      : null,
  );
  // Dernier numéro attribué : la numérotation continue après une dépublication.
  const [lastVersion, setLastVersion] = useState(props.publishedVersion);
  const [publish, setPublish] = useState<PublishState>({ kind: "idle" });
  const [generating, setGenerating] = useState(false);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [truncated, setTruncated] = useState(false);
  // Rotation générée au minorant (null sinon) : « optimale » tant qu'elle n'est pas retouchée.
  const [optimalRotation, setOptimalRotation] = useState<PlannedMatch[] | null>(null);
  const [save, setSave] = useState<SaveState>({ kind: "idle" });
  const [copied, setCopied] = useState(false);
  const workerRef = useRef<Worker | null>(null);
  // Saisie non enregistrée retrouvée dans l'onglet (rechargement, session expirée) : restauration proposée.
  const [restorable, setRestorable] = useState<ScheduleDraft | null>(() => {
    const local = readLocalDraft(sessionStore(), tournament.id);
    return local && JSON.stringify(local) !== JSON.stringify(props.draft) ? local : null;
  });

  // Copie de secours de la saisie non enregistrée (effacée une fois enregistrée ou annulée).
  useEffect(() => {
    if (restorable) return; // ne pas écraser la copie retrouvée avant le choix de la personne
    if (dirty && draft) writeLocalDraft(sessionStore(), tournament.id, draft);
    else clearLocalDraft(sessionStore(), tournament.id);
  }, [draft, dirty, restorable, tournament.id]);

  function restoreLocalDraft() {
    if (!restorable) return;
    replace(restorable);
    setRestorable(null);
    setMode("editor");
  }

  function discardLocalDraft() {
    clearLocalDraft(sessionStore(), tournament.id);
    setRestorable(null);
  }

  useEffect(() => () => workerRef.current?.terminate(), []);

  // Une saisie non enregistrée n'est pas perdue sans avertissement.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      // Anciens navigateurs : la boîte de confirmation n'apparaît qu'avec returnValue.
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  /** Remplace le brouillon courant (entrée d'historique annulable). */
  function replace(next: ScheduleDraft) {
    setHistory((h) => (h ? applyEdit(h, () => next) : createHistory(next)));
    if (save.kind === "saved" || save.kind === "error") setSave({ kind: "idle" });
  }

  /** Modification manuelle : la rotation est gardée, les ruptures recalculées. */
  function edit(next: ScheduleDraft) {
    replace(rebuildRuptures(next, teams).draft);
  }

  function step(move: (h: History) => History) {
    setHistory((h) => (h ? move(h) : h));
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
        setGenerationError(
          tournamentErrorMessage(response.code === "NO_ROTATION_WORKSHOP" ? response.code : "GENERATION_FAILED"),
        );
        return;
      }
      replace({ ...answers, matches: response.result.matches });
      setTruncated(response.result.truncated);
      setOptimalRotation(
        response.result.reachedLowerBound ? response.result.matches.filter((m) => m.phase === "rotation") : null,
      );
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
    () =>
      draft ? detectConflicts(draft, { teams: props.teams, workshops, categories, previouslyScheduledTeamIds }) : [],
    [draft, props.teams, workshops, categories, previouslyScheduledTeamIds],
  );
  const blocking = conflicts.filter((c) => c.level === "blocking");
  // Dépassements seuls : les rencontres de rupture sont déjà recalculées à chaque modification.
  const overruns = useMemo(() => (draft ? ruptureOverruns(draft, teams) : []), [draft, teams]);
  // Planning en décalage avec les équipes inscrites (ajout, forfait, retrait).
  const outOfSync = conflicts.filter((c) => c.code === "TEAM_MISSING" || c.code === "TEAM_NOT_ELIGIBLE");

  async function onSave() {
    if (!draft || blocking.length > 0) return;
    setSave({ kind: "saving" });
    setCopied(false);
    const saving = draft;
    let result: Awaited<ReturnType<typeof saveSchedule>>;
    try {
      result = await saveSchedule(tournament.id, revision, saving);
    } catch {
      // Réseau coupé, serveur indisponible : la saisie reste sur la page (et dans l'onglet).
      setSave({ kind: "error", message: tournamentErrorMessage("SCHEDULE_REQUEST_FAILED") });
      return;
    }
    if (result.ok) {
      setRevision(result.revision);
      setSavedDraft(saving);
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

  async function onPublish() {
    if (!draft || dirty || blocking.length > 0 || revision === 0) return;
    const next = lastVersion + 1;
    if (!window.confirm(`Publier la version ${next} ? Le public et le staff verront ce planning.`)) return;
    setPublish({ kind: "busy" });
    let result: Awaited<ReturnType<typeof publishSchedule>>;
    try {
      const snapshot = buildSnapshot(draft, {
        tournament: {
          id: tournament.id,
          name: tournament.name,
          slug: tournament.slug,
          startsOn: tournament.startsOn,
          endsOn: tournament.endsOn,
        },
        teams: props.teams,
        workshops,
        categories,
        generatedAt: new Date().toISOString(),
      });
      result = await publishSchedule(tournament.id, revision, snapshot);
    } catch {
      // Instantané impossible à construire, réseau coupé : jamais bloqué sur « Publication… ».
      setPublish({ kind: "error", message: tournamentErrorMessage("SCHEDULE_REQUEST_FAILED") });
      return;
    }
    if (result.ok) {
      setPublication({ version: result.version, at: new Date().toISOString(), revision });
      setLastVersion(result.version);
      setPublish({ kind: "idle" });
    } else if (result.code === "SCHEDULE_STALE") {
      setPublish({ kind: "idle" });
      setSave({ kind: "stale" });
    } else {
      setPublish({ kind: "error", message: result.message });
    }
  }

  async function onUnpublish() {
    if (!publication) return;
    if (
      !window.confirm("Dépublier ? Le public et le staff ne verront plus de planning jusqu'à la prochaine publication.")
    )
      return;
    setPublish({ kind: "busy" });
    let result: Awaited<ReturnType<typeof unpublishSchedule>>;
    try {
      result = await unpublishSchedule(tournament.id);
    } catch {
      setPublish({ kind: "error", message: tournamentErrorMessage("SCHEDULE_REQUEST_FAILED") });
      return;
    }
    if (result.ok) {
      setPublication(null);
      setPublish({ kind: "idle" });
    } else {
      setPublish({ kind: "error", message: result.message });
    }
  }

  const statusLine =
    save.kind === "saved"
      ? `Enregistré (révision ${save.revision}).`
      : dirty
        ? "Modifications non enregistrées."
        : props.status === "none" && revision === 0
          ? "Aucun planning enregistré."
          : `Enregistré (révision ${revision}).`;
  const modifiedSincePublication = publication !== null && (dirty || revision !== publication.revision);
  const publishBlocker =
    tournament.status === "draft"
      ? "Le tournoi est encore en brouillon : ouvrez-le avant de publier son planning."
      : revision === 0
        ? "Enregistrez le planning avant de le publier."
        : dirty
          ? "Enregistrez vos modifications avant de publier."
          : blocking.length > 0
            ? "Corrigez les conflits bloquants avant de publier."
            : publication && !modifiedSincePublication
              ? "La version en ligne est à jour."
              : null;

  const restoreBanner = restorable && <RestoreBanner onRestore={restoreLocalDraft} onDiscard={discardLocalDraft} />;

  if (mode === "wizard" || !draft) {
    return (
      <div className="flex flex-col gap-3">
        {restoreBanner}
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
      {restoreBanner}
      <section
        aria-labelledby="planning-etat"
        className="flex flex-col gap-2 rounded border border-muted bg-surface p-3"
      >
        <h2 id="planning-etat" className="font-heading text-xl">
          Planning
        </h2>
        <p className="text-sm" role="status">
          {statusLine}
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
              if (window.confirm("Régénérer remplace la rotation et les ruptures actuelles. Continuer ?"))
                setMode("wizard");
            }}
          >
            Modifier les réponses et régénérer
          </Button>
        </div>
        {blocking.length > 0 && (
          <div role="alert" className="text-sm">
            <p className="font-semibold">Enregistrement impossible tant que ces problèmes demeurent :</p>
            <ul className="list-disc pl-5">
              {blocking.slice(0, 5).map((c, i) => (
                <li key={i}>{c.message}</li>
              ))}
            </ul>
            {blocking.length > 5 && (
              <p>… et {blocking.length - 5} autre(s) : voir la liste des conflits sous la grille.</p>
            )}
          </div>
        )}
        {save.kind === "error" && (
          <p role="alert" className="text-sm font-semibold">
            {save.message}
          </p>
        )}
        {save.kind === "stale" && (
          <div role="alert" className="flex flex-col gap-2 text-sm">
            <p className="font-semibold">{tournamentErrorMessage("SCHEDULE_STALE")}</p>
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

      <section
        aria-labelledby="publication-titre"
        className="flex flex-col gap-2 rounded border border-muted bg-surface p-3"
      >
        <h2 id="publication-titre" className="font-heading text-xl">
          Publication
        </h2>
        <p className="text-sm" role="status">
          {publication
            ? `Version ${publication.version} publiée le ${publishedFormat.format(new Date(publication.at))}.`
            : lastVersion > 0
              ? `Non publié (dépublié ; dernière version : ${lastVersion}).`
              : "Non publié : le public et le staff ne voient pas encore de planning."}
        </p>
        {modifiedSincePublication && (
          <p className="text-sm font-semibold">
            Modifié depuis la publication : le public et le staff voient encore la version {publication.version}.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={onPublish} disabled={publish.kind === "busy" || publishBlocker !== null}>
            {publish.kind === "busy" ? "Publication…" : `Publier le planning (version ${lastVersion + 1})`}
          </Button>
          {publication && (
            <Button type="button" variant="danger" onClick={onUnpublish} disabled={publish.kind === "busy"}>
              Dépublier
            </Button>
          )}
        </div>
        {publishBlocker && <p className="text-xs text-muted">{publishBlocker}</p>}
        {publish.kind === "error" && (
          <p role="alert" className="text-sm font-semibold">
            {publish.message}
          </p>
        )}
      </section>

      <PlanningDocuments
        tournament={tournament}
        draft={draft}
        teams={props.teams}
        workshops={workshops}
        categories={categories}
        publishedVersion={publication?.version ?? null}
      />

      {outOfSync.length > 0 && (
        <section
          aria-labelledby="decalage-titre"
          className="flex flex-col gap-2 rounded border-2 border-amber-500 bg-surface p-3 text-sm"
        >
          <h2 id="decalage-titre" className="font-heading text-lg">
            Le planning ne correspond plus aux équipes inscrites
          </h2>
          <ul className="list-disc pl-5">
            {outOfSync.slice(0, 8).map((c, i) => (
              <li key={i}>{c.message}</li>
            ))}
          </ul>
          {outOfSync.length > 8 && <p>… et {outOfSync.length - 8} autre(s).</p>}
          <p>Régénérez le planning, ou ajustez-le à la main dans la grille (« Faire jouer », échanges).</p>
          <div>
            <Button
              type="button"
              variant="secondary"
              disabled={generating}
              onClick={() => {
                if (window.confirm("Les ajustements manuels seront perdus. Régénérer le planning ?")) generate(draft);
              }}
            >
              Régénérer
            </Button>
          </div>
        </section>
      )}

      <GenerationStatus generating={generating} error={generationError} onCancel={cancelGeneration} />

      <section aria-labelledby="grille-titre" className="flex flex-col gap-3">
        <h2 id="grille-titre" className="font-heading text-xl">
          Grille de rotation
        </h2>
        <RotationGrid
          draft={draft}
          teams={teams}
          allTeams={props.teams}
          workshops={workshops}
          categories={categories}
          conflicts={conflicts}
          canUndo={(history?.past.length ?? 0) > 0}
          canRedo={(history?.future.length ?? 0) > 0}
          onEdit={edit}
          onUndo={() => step(undo)}
          onRedo={() => step(redo)}
        />
      </section>

      <QualityPanel
        draft={draft}
        teams={teams}
        workshops={workshops}
        truncated={truncated}
        optimal={unchangedRotation(draft.matches, optimalRotation)}
      />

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

function RestoreBanner({ onRestore, onDiscard }: { onRestore: () => void; onDiscard: () => void }) {
  return (
    <section
      aria-labelledby="restauration-titre"
      className="flex flex-col gap-2 rounded border-2 border-primary bg-surface p-3 text-sm"
    >
      <h2 id="restauration-titre" className="font-heading text-lg">
        Saisie non enregistrée retrouvée
      </h2>
      <p>
        Ce navigateur a gardé une version du planning modifiée dans cet onglet et jamais enregistrée. Voulez-vous la
        reprendre ?
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={onRestore}>
          Reprendre ma saisie
        </Button>
        <Button type="button" variant="secondary" onClick={onDiscard}>
          Ignorer
        </Button>
      </div>
    </section>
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
        <div
          role="status"
          className="flex flex-wrap items-center gap-2 rounded border border-primary bg-surface p-3 text-sm"
        >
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
