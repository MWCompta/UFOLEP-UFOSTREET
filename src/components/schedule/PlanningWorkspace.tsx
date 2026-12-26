"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import {
  publishSchedule,
  saveSchedule,
  saveScheduleRest,
  unpublishSchedule,
} from "@/app/(tournoi)/espace/tournois/[id]/planning/actions";
import { NOTICE } from "@/components/espace/TournamentFlash";
import { Button } from "@/components/ui/Button";
import { SectionTitle } from "@/components/ui/SectionTitle";
import { detectConflicts } from "@/domain/schedule/conflicts";
import { applyEdit, createHistory, redo, undo, type History } from "@/domain/schedule/edits";
import type { PlayGroup } from "@/domain/schedule/groups";
import { buildSnapshot } from "@/domain/schedule/snapshot";
import type { PlannedMatch, ScheduleDraft, TeamRef, WorkshopRef } from "@/domain/schedule/types";
import {
  rebuildRuptures,
  ruptureOverruns,
  schedulableTeams,
  setDayRoundCount,
  unchangedRotation,
} from "@/lib/schedule/build";
import { clearLocalDraft, readLocalDraft, sessionStore, writeLocalDraft } from "@/lib/schedule/local-draft";
import {
  closedWorkshopConflicts,
  keepsFrozen,
  rebuildRestRuptures,
  restAbsences,
  restBlockingConflicts,
  restFromRounds,
  restPayload,
  restPlan,
  restSnapshotDraft,
  withRestRounds,
  type RestData,
} from "@/lib/schedule/rest-plan";
import { tournamentErrorMessage } from "@/lib/tournaments/errors";
import type { WorkerMessage, WorkerResponse } from "./generate.worker";
import { PlanningDocuments } from "./PlanningDocuments";
import { QualityPanel } from "./QualityPanel";
import { RecalculateButton, RestBanner, RestConfirmation } from "./RecalculateRest";
import { RotationGrid } from "./RotationGrid";
import { ScheduleWizard, type WizardTournament } from "./ScheduleWizard";
import { TimelineEditor } from "./TimelineEditor";

export type PlanningWorkspaceProps = {
  tournament: WizardTournament & { id: string; name: string; slug: string; status: string };
  /** Toutes les équipes du tournoi (statuts compris), sans donnée de joueur·se. */
  teams: TeamRef[];
  workshops: WorkshopRef[];
  categories: { id: string; label: string }[];
  /** Groupes de rencontre fusionnés (une catégorie absente forme un groupe seul). */
  groups: PlayGroup[];
  draft: ScheduleDraft | null;
  revision: number;
  publishedVersion: number;
  publishedAt: string | null;
  publishedRevision: number | null;
  status: "draft" | "published" | "none";
  /** État figé et liste précédente (recalcul de la suite du planning). */
  rest: RestData;
};

const FROZEN_EDIT_MESSAGE = "Modification refusée : elle touche un tour ou un bloc déjà commencé, qui ne change plus.";
const FROZEN_SAVE_MESSAGE =
  "Les tours ou blocs déjà commencés ne correspondent plus au planning enregistré (saisie restaurée ou ancienne) : rechargez la page, puis relancez le recalcul.";

/** Tours et blocs figés de la suite du planning en cours d'édition. */
type RestScope = { fromRound: number; frozenBreaks: Set<number> };

/** Version en ligne : numéro, date, révision enregistrée qu'elle reproduit. */
type Publication = { version: number; at: string; revision: number } | null;

type PublishState = { kind: "idle" } | { kind: "busy" } | { kind: "error"; message: string };

type SaveState =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "saved"; revision: number }
  | { kind: "error"; code: string; message: string }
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
  const { tournament, workshops, categories, groups } = props;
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
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();

  // Recalcul de la suite du planning : ce qui est figé, d'après le planning enregistré et l'état du tournoi.
  const plan = useMemo(
    () => (props.draft ? restPlan(props.draft, props.teams, props.rest) : null),
    [props.draft, props.teams, props.rest],
  );
  // Un tour, un bloc lancé ou un résultat : le planning ne se modifie plus que par sa suite.
  const started =
    props.rest.launched.length > 0 || props.rest.lockedRounds.length > 0 || props.rest.lockedBreakIndexes.length > 0;
  // Recalcul fait dans cet onglet (premier tour et blocs figés du calcul), pas encore enregistré.
  const [restCalc, setRestCalc] = useState<RestScope | null>(null);
  const [confirmingRest, setConfirmingRest] = useState(false);
  // Retouche refusée parce qu'elle touchait un tour ou un bloc commencé.
  const [frozenNotice, setFrozenNotice] = useState<string | null>(null);
  const restScope: RestScope | null =
    restCalc ??
    (started && plan ? { fromRound: plan.fromRound ?? plan.totalRounds + 1, frozenBreaks: plan.frozenBreaks } : null);
  // Pendant le tournoi, enregistrer et publier vont ensemble (la table de marque exige un planning publié).
  // Dès qu'un créneau est lancé ou un résultat saisi, même avec F = 1 : sinon le planning repasse en brouillon.
  const publishWithSave = restScope !== null && (started || restScope.fromRound > 1);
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

  /**
   * Modification manuelle : la rotation est gardée, les ruptures recalculées.
   * Suite du planning : les tours et blocs figés ne changent pas, les autres
   * ruptures sont reconstruites avec les seules équipes du calcul.
   */
  function edit(next: ScheduleDraft) {
    if (restScope && plan) {
      if (draft && !keepsFrozen(draft, next, restScope.fromRound, restScope.frozenBreaks)) {
        setFrozenNotice(FROZEN_EDIT_MESSAGE);
        return;
      }
      setFrozenNotice(null);
      replace(rebuildRestRuptures(next, plan.calcTeams, restScope.frozenBreaks, props.rest.closedWorkshopIds));
      return;
    }
    replace(rebuildRuptures(next, teams).draft);
  }

  function step(move: (h: History) => History) {
    setHistory((h) => (h ? move(h) : h));
    if (save.kind === "saved" || save.kind === "error") setSave({ kind: "idle" });
  }

  function generate(answers: ScheduleDraft) {
    runWorker(answers, { draft: answers, teams, workshops }, null);
  }

  /** Recalcul de la suite du planning enregistré, avec la liste d'équipes à jour. */
  function recalculate() {
    setConfirmingRest(false);
    if (!props.draft || !plan || plan.fromRound === null) return;
    const scope: RestScope = { fromRound: plan.fromRound, frozenBreaks: new Set(plan.frozenBreaks) };
    runWorker(
      props.draft,
      {
        kind: "rest",
        request: {
          draft: props.draft,
          teams: plan.calcTeams,
          workshops,
          fromRound: scope.fromRound,
          frozenBreakIndexes: [...scope.frozenBreaks],
          closedWorkshopIds: props.rest.closedWorkshopIds,
        },
      },
      scope,
    );
  }

  function runWorker(answers: ScheduleDraft, message: WorkerMessage, scope: RestScope | null) {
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
          tournamentErrorMessage(
            response.code === "NO_ROTATION_WORKSHOP" || response.code === "SCHEDULE_NOTHING_TO_RECALCULATE"
              ? response.code
              : "GENERATION_FAILED",
          ),
        );
        return;
      }
      setRestCalc(scope);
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
    worker.postMessage(message);
  }

  function cancelGeneration() {
    workerRef.current?.terminate();
    workerRef.current = null;
    setGenerating(false);
  }

  const conflicts = useMemo(
    () =>
      draft
        ? detectConflicts(draft, { teams: props.teams, workshops, categories, groups, previouslyScheduledTeamIds })
        : [],
    [draft, props.teams, workshops, categories, groups, previouslyScheduledTeamIds],
  );
  const restFrom = restScope?.fromRound;
  const restFrozen = restScope?.frozenBreaks;
  const closedWorkshopIds = props.rest.closedWorkshopIds;
  // Suite du planning : un conflit entièrement dans un tour ou un bloc figé ne bloque pas ; une
  // rencontre recalculée sur un atelier fermé bloque.
  const blocking = useMemo(
    () =>
      draft && restFrom !== undefined && restFrozen
        ? restBlockingConflicts(
            draft,
            { teams: props.teams, workshops, categories, groups, previouslyScheduledTeamIds },
            restFrom,
            restFrozen,
            closedWorkshopIds,
          )
        : conflicts.filter((c) => c.level === "blocking"),
    [
      draft,
      conflicts,
      restFrom,
      restFrozen,
      closedWorkshopIds,
      props.teams,
      workshops,
      categories,
      groups,
      previouslyScheduledTeamIds,
    ],
  );
  // Conflits marqués dans la grille : ateliers fermés compris dans la suite du planning.
  const gridConflicts = useMemo(
    () =>
      draft && restFrom !== undefined && restFrozen
        ? [...conflicts, ...closedWorkshopConflicts(draft, workshops, restFrom, restFrozen, closedWorkshopIds)]
        : conflicts,
    [draft, conflicts, restFrom, restFrozen, closedWorkshopIds, workshops],
  );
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
      setSave({
        kind: "error",
        code: "SCHEDULE_REQUEST_FAILED",
        message: tournamentErrorMessage("SCHEDULE_REQUEST_FAILED"),
      });
      return;
    }
    if (result.ok) {
      setRevision(result.revision);
      setSavedDraft(saving);
      setSave({ kind: "saved", revision: result.revision });
    } else if (result.code === "SCHEDULE_STALE") {
      setSave({ kind: "stale" });
    } else {
      setSave({ kind: "error", code: result.code, message: result.message });
    }
  }

  /** Contexte de l'instantané publié : premiers tours des équipes ajoutées et absences compris. */
  function snapshotContext(fromRounds: Record<string, number>, absences: RestData["absences"]) {
    return {
      tournament: {
        id: tournament.id,
        name: tournament.name,
        slug: tournament.slug,
        startsOn: tournament.startsOn,
        endsOn: tournament.endsOn,
      },
      teams: withRestRounds(props.teams, fromRounds, absences),
      workshops,
      categories,
      groups,
      generatedAt: new Date().toISOString(),
    };
  }

  /**
   * Enregistrement de la suite du planning (save_schedule_rest) : seules les
   * rencontres des tours ≥ F et des blocs non figés partent. Pendant le
   * tournoi (F > 1), l'instantané est publié dans la même opération.
   */
  async function onSaveRest() {
    if (!draft || !restScope || !plan || blocking.length > 0) return;
    const fromRound = restScope.fromRound;
    // Un tour a démarré depuis le calcul (données rechargées) : le serveur refuserait.
    if (plan.fromRound === null || plan.fromRound > fromRound) {
      setSave({
        kind: "error",
        code: "SCHEDULE_ROUND_STARTED",
        message: tournamentErrorMessage("SCHEDULE_ROUND_STARTED"),
      });
      return;
    }
    // Le brouillon doit garder les rencontres figées de la base : sinon l'instantané publié mentirait.
    if (!props.draft || !keepsFrozen(props.draft, draft, fromRound, restScope.frozenBreaks)) {
      setSave({ kind: "error", code: "SCHEDULE_FROZEN_MISMATCH", message: FROZEN_SAVE_MESSAGE });
      return;
    }
    const saved = props.draft;
    const payload = restPayload(draft, fromRound, restScope.frozenBreaks);
    const withPublish = publishWithSave;
    const next = lastVersion + 1;
    if (
      withPublish &&
      !window.confirm(`Valider et publier la version ${next} ? Le public, le staff et l'écran verront ce planning.`)
    )
      return;
    setSave({ kind: "saving" });
    setCopied(false);
    const saving = draft;
    let result: Awaited<ReturnType<typeof saveScheduleRest>>;
    try {
      const snapshot = withPublish
        ? buildSnapshot(
            restSnapshotDraft(saved, draft, fromRound, restScope.frozenBreaks),
            snapshotContext(
              restFromRounds(plan, payload, fromRound, props.rest.fromRounds),
              restAbsences(plan, props.teams, payload, fromRound, props.rest.absences),
            ),
          )
        : null;
      result = await saveScheduleRest(tournament.id, revision, fromRound, { ...draft, matches: payload }, snapshot);
    } catch {
      setSave({
        kind: "error",
        code: "SCHEDULE_REQUEST_FAILED",
        message: tournamentErrorMessage("SCHEDULE_REQUEST_FAILED"),
      });
      return;
    }
    if (result.ok) {
      setRevision(result.revision);
      setSavedDraft(saving);
      setSave({ kind: "saved", revision: result.revision });
      setRestCalc(null);
      if (withPublish) {
        setPublication({ version: next, at: new Date().toISOString(), revision: result.revision });
        setLastVersion(next);
        setPublish({ kind: "idle" });
      }
    } else if (result.code === "SCHEDULE_STALE") {
      setSave({ kind: "stale" });
    } else {
      setSave({ kind: "error", code: result.code, message: result.message });
      // Tour commencé pendant le calcul : données rechargées pour relancer le recalcul avec le bon tour.
      if (result.code === "SCHEDULE_ROUND_STARTED") startRefresh(() => router.refresh());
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
      // Premiers tours et absences enregistrés (teams.schedule_from_round, schedule_absences) : à chaque publication.
      const snapshot = buildSnapshot(draft, snapshotContext(props.rest.fromRounds, props.rest.absences));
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
  // Une requête en cours (calcul, enregistrement, publication, rechargement) : aucune autre action.
  const busy = generating || save.kind === "saving" || publish.kind === "busy" || refreshing;
  const showRestBanner = plan !== null && plan.bannerNeeded && plan.totalRounds > 0 && restCalc === null;
  const nothingToSave = restScope !== null && plan?.fromRound === null;
  const openRestConfirmation = () => setConfirmingRest(true);

  if (mode === "wizard" || !draft) {
    return (
      <div className="flex flex-col gap-3">
        {restoreBanner}
        <ScheduleWizard
          tournament={tournament}
          teams={teams}
          workshops={workshops}
          categories={categories}
          groups={groups}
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
      {showRestBanner && <RestBanner plan={plan} busy={busy} onRecalculate={openRestConfirmation} />}
      {confirmingRest && plan && props.draft && (
        <RestConfirmation
          plan={plan}
          saved={props.draft}
          teams={props.teams}
          categories={categories}
          groups={groups}
          absences={props.rest.absences}
          dirty={dirty}
          onCancel={() => setConfirmingRest(false)}
          onConfirm={recalculate}
        />
      )}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <section aria-labelledby="planning-etat" className="panel flex min-w-0 flex-col gap-3 p-5">
          <SectionTitle id="planning-etat">Planning</SectionTitle>
          <p className="text-sm" role="status">
            {statusLine}
          </p>
          {restScope && plan && (
            <p className="text-sm">
              {restScope.fromRound > plan.totalRounds
                ? "Tous les tours ont commencé : ils ne sont plus modifiables."
                : restScope.fromRound > 1
                  ? `Tours 1 à ${restScope.fromRound - 1} commencés : ils ne sont plus modifiables, comme les blocs déjà lancés. Le déroulé (horaires, blocs) est figé.`
                  : "Suite du planning : le déroulé (horaires, blocs) est figé ; seules les rencontres se retouchent."}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {publishWithSave ? (
              <Button
                type="button"
                onClick={onSaveRest}
                disabled={busy || blocking.length > 0 || !dirty || nothingToSave}
              >
                {save.kind === "saving" ? "Publication…" : "Valider et publier"}
              </Button>
            ) : (
              <Button
                type="button"
                onClick={restScope ? onSaveRest : onSave}
                disabled={busy || blocking.length > 0 || nothingToSave}
              >
                {save.kind === "saving" ? "Enregistrement…" : "Enregistrer"}
              </Button>
            )}
            {!started && (
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  if (window.confirm("Régénérer remplace la rotation et les ruptures actuelles. Continuer ?"))
                    setMode("wizard");
                }}
              >
                Modifier les réponses et régénérer
              </Button>
            )}
          </div>
          {publishWithSave && (
            <p className="text-xs text-muted">
              Pendant le tournoi, la suite du planning est enregistrée et publiée en une seule opération : la table de
              marque et l&apos;écran suivent la nouvelle version.
            </p>
          )}
          {plan && plan.totalRounds > 0 && (
            <details className="border-t-2 border-primary/15 pt-2 text-sm">
              <summary className="flex min-h-11 cursor-pointer items-center font-heading text-lg leading-none tracking-wide">
                Plus d&apos;actions
              </summary>
              <div className="mt-2 flex flex-col gap-1">
                <p>
                  Recalcule les tours pas encore commencés avec la liste d&apos;équipes à jour (ajouts sur place,
                  forfaits).
                </p>
                <RecalculateButton plan={plan} busy={busy} variant="secondary" onClick={openRestConfirmation} />
              </div>
            </details>
          )}
          {blocking.length > 0 && (
            <div role="alert" className="border-2 border-l-8 border-accent bg-background px-4 py-3 text-sm">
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
            <p role="alert" className="text-sm font-semibold text-accent">
              {save.message}
            </p>
          )}
          {save.kind === "error" && save.code === "SCHEDULE_ROUND_STARTED" && plan && (
            <RecalculateButton plan={plan} busy={busy} onClick={openRestConfirmation} />
          )}
          {save.kind === "stale" && (
            <div
              role="alert"
              className="flex flex-col gap-2 border-2 border-l-8 border-accent bg-background px-4 py-3 text-sm"
            >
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
                  className="mt-2 h-40 w-full border-2 border-primary bg-background p-2 font-mono text-xs"
                  value={JSON.stringify(draft, null, 2)}
                />
              </details>
            </div>
          )}
        </section>

        <section aria-labelledby="publication-titre" className="panel flex min-w-0 flex-col gap-3 p-5">
          <SectionTitle id="publication-titre">Publication</SectionTitle>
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
            <Button type="button" onClick={onPublish} disabled={busy || publishBlocker !== null}>
              {publish.kind === "busy" ? "Publication…" : `Publier le planning (version ${lastVersion + 1})`}
            </Button>
            {publication && (
              <Button type="button" variant="danger" onClick={onUnpublish} disabled={busy}>
                Dépublier
              </Button>
            )}
          </div>
          {publishBlocker && <p className="text-xs text-muted">{publishBlocker}</p>}
          {publish.kind === "error" && (
            <p role="alert" className="text-sm font-semibold text-accent">
              {publish.message}
            </p>
          )}
        </section>
      </div>

      <PlanningDocuments
        tournament={tournament}
        draft={draft}
        teams={props.teams}
        workshops={workshops}
        categories={categories}
        groups={groups}
        publishedVersion={publication?.version ?? null}
      />

      {outOfSync.length > 0 && !showRestBanner && restScope === null && (
        <section
          aria-labelledby="decalage-titre"
          className="flex flex-col gap-2 border-2 border-l-8 border-primary border-l-accent bg-background p-5 text-sm"
        >
          <SectionTitle id="decalage-titre">Le planning ne correspond plus aux équipes inscrites</SectionTitle>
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
              disabled={busy}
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

      <section aria-labelledby="grille-titre" className="panel flex min-w-0 flex-col gap-3 p-5">
        <SectionTitle id="grille-titre">Grille de rotation</SectionTitle>
        {frozenNotice && restScope && (
          <p role="alert" className="text-sm font-semibold text-accent">
            {frozenNotice}
          </p>
        )}
        <RotationGrid
          draft={draft}
          teams={restScope && plan ? plan.calcTeams : teams}
          frozenBefore={restScope?.fromRound}
          allTeams={props.teams}
          workshops={workshops}
          categories={categories}
          groups={groups}
          conflicts={gridConflicts}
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

      <section aria-labelledby="deroule-titre" className="panel flex min-w-0 flex-col gap-3 p-5">
        <SectionTitle id="deroule-titre">Déroulé</SectionTitle>
        <fieldset disabled={restScope !== null} className="contents">
          <TimelineEditor
            draft={draft}
            startsOn={tournament.startsOn}
            endsOn={tournament.endsOn}
            teams={teams}
            workshops={workshops}
            categories={categories}
            groups={groups}
            overruns={overruns}
            onChange={edit}
            onRemoveRounds={(dayIndex, roundCount) => {
              if (!window.confirm("Retirer des tours régénère la rotation (même graine). Continuer ?")) return;
              generate(setDayRoundCount(draft, dayIndex, roundCount));
            }}
          />
        </fieldset>
      </section>
    </div>
  );
}

function RestoreBanner({ onRestore, onDiscard }: { onRestore: () => void; onDiscard: () => void }) {
  return (
    <section
      aria-labelledby="restauration-titre"
      className="flex flex-col gap-3 border-2 border-primary bg-background p-5 text-sm shadow-[6px_6px_0_var(--color-secondary)]"
    >
      <SectionTitle id="restauration-titre">Saisie non enregistrée retrouvée</SectionTitle>
      <p>
        Ce navigateur a gardé une version du planning modifiée dans cet onglet et jamais enregistrée. Voulez-vous la
        reprendre ?
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={onRestore}>
          Reprendre ma saisie
        </Button>
        <Button type="button" variant="neutral" onClick={onDiscard}>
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
        <div role="status" className={`flex flex-wrap items-center gap-3 ${NOTICE.info}`}>
          <span>Génération… (quelques secondes)</span>
          <Button type="button" variant="danger" onClick={onCancel}>
            Annuler
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className={NOTICE.alert}>
          {error}
        </p>
      )}
    </div>
  );
}
