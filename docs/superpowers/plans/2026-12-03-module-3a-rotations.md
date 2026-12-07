# Module 3a — Rotations, déroulé, ajustement, publication : Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Le chargé construit le planning de la phase préliminaire (un ou plusieurs jours) : assistant de questions, génération de la rotation et des ruptures dans le navigateur, déroulé horaire, ajustement manuel avec détection des conflits, enregistrement contrôlé en base, publication versionnée.

**Architecture:** Logique pure dans `src/domain/schedule/` (types, horaires, scénarios, générateur, ruptures, conflits, éditions), testée par Vitest et exécutée **dans le navigateur** (Web Worker pour la génération — limite de calcul Cloudflare 10 ms/requête). La base revérifie les règles strictes (`save_schedule`, tout ou rien) et sert une copie publiée figée (instantané) au public et au staff.

**Tech Stack:** existant (Next.js 16, React 19, zod 4, Supabase, Vitest, Playwright). Aucune nouvelle dépendance.

**Spec:** `docs/superpowers/specs/2026-12-03-module-3-rotations-pdf-design.md` (§4 à §7), document maître `docs/superpowers/specs/2026-11-30-plateforme-tournois-ufostreet-design.md` §10 Module 3, §8 (barèmes), Annexe A. Matrice de référence : `docs/references/rotation-luneville-2026-16-equipes-8-ateliers-12-tours.json`.

## Global Constraints

- Tout ce qui s'appliquait aux modules 1, 2 et 2 bis s'applique : français, RLS + droits explicites sur chaque nouvelle table et fonction (`tests/db/grants.test.ts` tenu à jour), `security definer set search_path = ''`, erreurs `P0001` message = code traduit dans `src/lib/tournaments/errors.ts`, journal d'audit sans données personnelles, aucun droit `anon` sur les tables.
- Les migrations jusqu'à `20261204000850` sont **en production** : ne jamais les modifier ; nouvelles migrations à partir de `20261205000900`.
- Lire `node_modules/next/dist/docs/` avant d'écrire du code Next (AGENTS.md).
- Génération et calculs lourds **dans le navigateur** ; aucune action serveur ne lance le générateur.
- Fuseau horaire : Europe/Paris pour tous les horaires affichés et calculés.
- Contraintes de rotation (document maître §10, priorités) : dures = une rencontre par équipe et par tour, une rencontre par atelier et par tour, jamais deux catégories dans une rencontre, rencontre à trois seulement sur un atelier dont la règle n'est pas `versus` ; pondérées dans l'ordre = (1) chaque équipe visite chaque atelier au moins une fois puis passages répartis à ±1, (4) pas deux fois le même adversaire, (5) repos équilibrés (écart ≤ 1 dans une catégorie).
- Durée d'un tour par défaut = plus longue `duration_minutes` des ateliers en rotation + 2.
- Formats de rupture : `together`, `duels`, `passages`, `free` ; pré-réglages : 1 contre 1 → `duels`, Agilité → `together`, Parkour/Workout → `together`, Talent UFO STREET → `passages`.
- Scénarios : `single_day`, `split_two_days`, `rotation_then_finals`, `category_per_day`, `full_each_day`.
- Équipes planifiables : `confirmed`, `present` ; une équipe `forfait` déjà au planning y reste.
- Public et staff ne voient que la dernière version publiée ; PDF/aperçu d'un brouillon marqués « BROUILLON » (3b).

## Review Focus

1. **Moins de tours que d'ateliers, ou plus d'équipes que de places** (ex. 20 équipes, 8 ateliers) → l'outil l'annonce avant de générer (« x équipes au repos par tour », « certains ateliers ne seront pas visités par toutes les équipes ») et produit quand même un planning valide → tests Task 3 et Task 6.
2. **Équipes ajoutées, retirées ou passées forfait après génération** → bandeau de décalage, l'enregistrement d'un ajustement reste possible (forfait conservé), une équipe retirée (`rejected`) bloque avec un message clair → tests Task 1 et Task 7.
3. **Modification concurrente** (deux onglets, deux chargés) → le second enregistrement sur une version périmée est refusé (`SCHEDULE_STALE`), rien n'est écrasé silencieusement → tests Task 1.
4. **Une seule équipe dans une catégorie, ou catégorie sans équipe** → aucune rencontre pour elle, pas de plantage, avertissement → tests Task 3.
5. **Tournoi sur plusieurs jours avec dates hors période ou jour sans tour** → refus des dates hors `starts_on..ends_on`, jour à 0 tour accepté (temps forts seulement) → tests Task 1 et Task 2.

---

### Task 1: Base — planning, rencontres, publication

**Files:**
- Create: `supabase/migrations/20261205000900_schedule.sql`
- Modify: `supabase/seed.sql` (pré-réglages `rupture_format` des activités de rupture du catalogue), `src/lib/tournaments/errors.ts`
- Test: `tests/db/schedule.test.ts`, `tests/db/grants.test.ts`

**Interfaces:**
- Produces (tables) : `schedules`, `schedule_days`, `schedule_breaks`, `matches`, `match_teams` selon la spec §5, plus :
  - `schedules.revision int not null default 0` (incrémenté à chaque `save_schedule`, contrôle de concurrence) ; `schedules.settings jsonb` (réponses de l'assistant : scénario, mode impair, graine) ; `schedules.published_snapshot jsonb null` (copie publiée : jours, blocs, rencontres avec numéros/noms d'équipes, libellés d'ateliers et de terrains, catégories, horaires calculés côté client et transmis) ; `published_version int not null default 0`, `published_at`.
  - `matches.result_locked boolean not null default false` (le module 4 le passera à vrai à la première saisie).
  - `activities.rupture_format text not null default 'together' check (in ('together','duels','passages','free'))` ; `workshops.in_rotation boolean not null default true` (à la migration : `false` pour les ateliers existants dont l'activité est de famille `rupture` ou dont la règle est `contract`).
- Produces (fonctions, `authenticated` seulement, `can_manage_tournament`) :
  - `save_schedule(p_tournament_id uuid, p_expected_revision int, p_schedule jsonb) returns int` (nouvelle révision). `p_schedule` = `{ settings, roundMinutes, days:[{dayIndex,date,startTime,targetEndTime,roundCount,categoryIds}], breaks:[{dayIndex,afterRound,kind,label,minutes,workshopId?,ruptureFormat?,sortOrder}], matches:[{phase,round?,breakIndex?,workshopId,categoryId,teams:[{teamId,position,plannedAt?}]}] }`. Remplace tout ; si publié, le statut repasse `draft` (l'instantané publié reste servi).
  - `publish_schedule(p_tournament_id uuid, p_expected_revision int, p_snapshot jsonb) returns int` (nouvelle version publiée ; `SCHEDULE_STALE` si la révision a changé) ; refuse si `status = draft` du tournoi ou planning vide ; `unpublish_schedule(p_tournament_id uuid)`.
  - `public_schedule(p_slug text) returns jsonb` — `anon` + `authenticated` ; renvoie `published_snapshot` + version + date si publié et tournoi non brouillon, sinon `null`.
  - `staff_schedule(p_tournament_id uuid) returns jsonb` — staff du tournoi (`is_tournament_staff(..., '{}')`) ou chargé ; même contenu que `public_schedule`.
- Produces (codes d'erreur) : `SCHEDULE_STALE`, `SCHEDULE_TEAM_INVALID`, `SCHEDULE_TEAM_TWICE_IN_ROUND`, `SCHEDULE_WORKSHOP_TWICE_IN_ROUND`, `SCHEDULE_CATEGORY_MIX`, `SCHEDULE_WORKSHOP_INVALID`, `SCHEDULE_TRIO_NOT_ALLOWED`, `SCHEDULE_DAY_OUT_OF_RANGE`, `SCHEDULE_ROUND_OUT_OF_RANGE`, `SCHEDULE_RESULTS_LOCKED`, `SCHEDULE_EMPTY`, `SCHEDULE_TOURNAMENT_CLOSED`.

- [ ] **Step 1: Tests db** (`tests/db/schedule.test.ts`) : enregistrement valide → révision 1, lignes créées ; deuxième appel avec `p_expected_revision = 0` → `SCHEDULE_STALE` sans changement ; équipe deux fois au même tour → `SCHEDULE_TEAM_TWICE_IN_ROUND` ; deux rencontres même atelier même tour → `SCHEDULE_WORKSHOP_TWICE_IN_ROUND` ; deux catégories dans une rencontre → `SCHEDULE_CATEGORY_MIX` ; trio sur atelier `versus` → `SCHEDULE_TRIO_NOT_ALLOWED` ; atelier `in_rotation = false` en phase rotation → `SCHEDULE_WORKSHOP_INVALID` ; rupture sur atelier hors famille Rupture → `SCHEDULE_WORKSHOP_INVALID` ; équipe `rejected` → `SCHEDULE_TEAM_INVALID` ; équipe `forfeit` déjà au planning acceptée, équipe `forfeit` absente du planning précédent refusée ; date hors période → `SCHEDULE_DAY_OUT_OF_RANGE` ; jour à 0 tour accepté ; `result_locked` vrai sur une rencontre → `SCHEDULE_RESULTS_LOCKED` ; tournoi `finished` → `SCHEDULE_TOURNAMENT_CLOSED` ; chargé 57 → `FORBIDDEN` ; publication → version 1, `public_schedule(slug)` renvoie l'instantané ; nouvel enregistrement après publication → `public_schedule` renvoie toujours la version 1 ; dépublication → `null` ; tournoi brouillon → `null` ; `staff_schedule` accessible au staff du tournoi, refusé à un staff d'un autre tournoi ; audit sans nom d'équipe ni de joueur·se. Grants : aucun `anon` sur les 5 tables ; `save_schedule`/`publish_schedule`/`unpublish_schedule` non exécutables par `anon` ni `service_role`.
- [ ] **Step 2:** `pnpm test:db` → FAIL.
- [ ] **Step 3:** Migration + seed + codes d'erreur traduits en français.
- [ ] **Step 4:** `pnpm test:db` → PASS ; `pnpm typecheck`.
- [ ] **Step 5: Commit** `feat(db): planning, rencontres et publication du planning`

---

### Task 2: Domaine — types, horaires, scénarios

**Files:**
- Create: `src/domain/schedule/types.ts`, `src/domain/schedule/timeline.ts`, `src/domain/schedule/scenarios.ts`
- Test: `tests/unit/schedule-timeline.test.ts`, `tests/unit/schedule-scenarios.test.ts`

**Interfaces:**
- Produces (`types.ts`) :
  - `type Scenario = "single_day" | "split_two_days" | "rotation_then_finals" | "category_per_day" | "full_each_day"`
  - `type RuptureFormat = "together" | "duels" | "passages" | "free"`
  - `type ScheduleDay = { dayIndex: number; date: string /* AAAA-MM-JJ */; startTime: string /* HH:MM */; targetEndTime: string | null; roundCount: number; categoryIds: string[] | null }`
  - `type ScheduleBreak = { dayIndex: number; afterRound: number; kind: "rupture" | "story" | "show" | "ceremony" | "snack" | "pause"; label: string; minutes: number; workshopId?: string; ruptureFormat?: RuptureFormat; sortOrder: number }`
  - `type PlannedTeam = { teamId: string; position: number; plannedAt?: string /* ISO */ }`
  - `type PlannedMatch = { phase: "rotation" | "rupture"; round?: number; breakIndex?: number; workshopId: string; categoryId: string; teams: PlannedTeam[] }`
  - `type ScheduleDraft = { settings: { scenario: Scenario; oddTeamMode: "bye" | "trio"; seed: number }; roundMinutes: number; days: ScheduleDay[]; breaks: ScheduleBreak[]; matches: PlannedMatch[] }`
  - `type TeamRef = { id: string; number: number | null; name: string; categoryId: string; status: string }` ; `type WorkshopRef = { id: string; label: string; locationLabel: string; ruleType: string; durationMinutes: number; inRotation: boolean; isRupture: boolean; ruptureFormat: RuptureFormat }`
- Produces (`timeline.ts`) :
  - `defaultRoundMinutes(workshops: WorkshopRef[]): number` (max des `durationMinutes` des ateliers en rotation + 2 ; 14 si aucun)
  - `computeTimeline(draft: ScheduleDraft): TimelineEntry[]` où `TimelineEntry = { dayIndex; kind: "round" | ScheduleBreak["kind"]; round?: number; breakIndex?: number; label: string; start: string /* ISO Europe/Paris */; end: string }` — tours du jour dans l'ordre, blocs `afterRound` intercalés (plusieurs blocs au même point : `sortOrder`).
  - `dayOverrun(draft, dayIndex): { endTime: string; overMinutes: number; suggestions: { roundMinutes: number | null; roundsToRemove: number } } | null` — `null` si pas d'heure souhaitée ou pas de dépassement ; `roundMinutes` = plus grande durée entière ≥ 1 qui tient (sinon `null`), `roundsToRemove` = nombre minimal de tours à retirer ce jour-là.
- Produces (`scenarios.ts`) :
  - `buildDays(scenario: Scenario, input: { startsOn: string; endsOn: string; categoryIds: string[]; rotationWorkshops: number; startTime?: string }): ScheduleDay[]`
  - Règles : `single_day` → 1 jour, `roundCount = rotationWorkshops` ; `split_two_days` → 2 jours, `ceil(n/2)` + `floor(n/2)` ; `rotation_then_finals` → jour 1 `n` tours, jour 2 `0` tour ; `category_per_day` → un jour par catégorie (au plus le nombre de jours du tournoi ; au-delà, catégories restantes réparties sur le dernier jour), chacun `n` tours ; `full_each_day` → chaque jour `n` tours, toutes catégories. Heure de début par défaut `09:30`.
  - `scenarioAvailable(scenario, tournamentDays: number, categoryCount: number): boolean` (multi-jours seulement si le tournoi dure ≥ 2 jours ; `category_per_day` si ≥ 2 catégories).

- [ ] **Step 1: Tests** : Lunéville (12 tours de 12 min, début 13:30, ruptures après les tours 4 et 7 de 15 min, goûter après le 10 de 20 min) → tour 5 commence à 14:33, tour 12 finit à 16:44 ; deux blocs au même point ordonnés par `sortOrder` ; jour 2 recommence à son heure de début ; `dayOverrun` : fin souhaitée 16:00 → `overMinutes` et suggestions cohérentes, `roundMinutes` null si impossible ; `defaultRoundMinutes` ignore les ateliers hors rotation ; chaque scénario produit le bon nombre de jours et de tours, dates successives à partir de `startsOn`, jamais au-delà de `endsOn` ; `scenarioAvailable` faux pour multi-jours sur un tournoi d'un jour.
- [ ] **Step 2:** `pnpm vitest run tests/unit/schedule-timeline.test.ts tests/unit/schedule-scenarios.test.ts` → FAIL.
- [ ] **Step 3:** Implémenter (calcul d'heures en minutes depuis minuit ; conversion ISO Europe/Paris en tenant compte du changement d'heure via `Intl`).
- [ ] **Step 4:** Tests → PASS.
- [ ] **Step 5: Commit** `feat: horaires du déroulé et scénarios de planning`

---

### Task 3: Domaine — générateur de rotation et rapport de qualité

**Files:**
- Create: `src/domain/schedule/generator.ts`, `src/domain/schedule/quality.ts`, `src/domain/schedule/random.ts`
- Test: `tests/unit/schedule-generator.test.ts`, `tests/unit/schedule-quality.test.ts`

**Interfaces:**
- Consumes : types de Task 2.
- Produces :
  - `createRng(seed: number): () => number` (déterministe, ex. mulberry32)
  - `type RotationInput = { rounds: { round: number; categoryIds: string[] | null; resetVisits?: boolean }[]; teams: TeamRef[]; workshops: WorkshopRef[]; oddTeamMode: "bye" | "trio"; avoidOpponents?: [string, string][]; seed: number; timeBudgetMs?: number }` (`resetVisits` : la contrainte (1) recommence à ce tour — scénario `full_each_day`).
  - `generateRotation(input: RotationInput): PlannedMatch[]` (phase `rotation`), lève `Error("NO_ROTATION_WORKSHOP")` si aucun atelier en rotation.
  - `type QualityReport = { repeatedPairs: number; visitsMin: number; visitsMax: number; unvisited: { teamId: string; workshopId: string }[]; restsMin: number; restsMax: number; restsPerRound: number; hardViolations: string[] }`
  - `evaluateRotation(matches: PlannedMatch[], input: Pick<RotationInput, "rounds" | "teams" | "workshops">): QualityReport`
  - `capacityNotice(input): { restingPerRound: number; workshopsUnreachable: boolean }` (affiché avant génération).
- Approche (décidée par la spec, détails au constructeur) : construction gloutonne tour par tour puis recherche locale (échanges d'équipes dans un tour, échanges de rencontres entre ateliers d'un même tour, recuit simulé) sur un coût lexicographique `[violations dures, ateliers non visités, écart de passages > 1, adversaires répétés, écart de repos]` ; s'arrête à coût nul ou à `timeBudgetMs` (défaut 3000).

- [ ] **Step 1: Tests** (`schedule-generator.test.ts`) :
  - Lunéville : 16 équipes, 1 catégorie, 8 ateliers en rotation, 12 tours → `hardViolations = []`, `repeatedPairs = 0`, `unvisited = []`, `visitsMin >= 1`, `visitsMax <= 2`, chaque équipe joue à chaque tour.
  - Pour n ∈ {8, 10, 12, 14} équipes, 8 ateliers, tours ∈ {8, 12} : aucune violation dure ; `unvisited = []` quand tours ≥ ateliers et n ≤ 2 × ateliers ; `repeatedPairs = 0` quand tours ≤ n − 1.
  - 9 équipes, mode `bye` : une équipe au repos par tour, `restsMax − restsMin <= 1`.
  - 9 équipes, mode `trio`, un atelier `ranking` : exactement une rencontre à 3 par tour, toujours sur un atelier non `versus`.
  - Deux catégories (10 + 6 équipes) partageant 8 ateliers : jamais de rencontre mixte, une rencontre par atelier et par tour.
  - 20 équipes, 8 ateliers : 4 équipes au repos par tour, repos équilibrés, `capacityNotice` l'annonce.
  - Catégorie à 1 équipe : aucune rencontre pour elle, pas d'erreur.
  - `full_each_day` (2 × 8 tours, `resetVisits` au tour 9) : chaque équipe visite chaque atelier chaque jour ; `avoidOpponents` respecté quand c'est possible.
  - Même graine → même résultat ; Lunéville résolu en < 5 s (`timeBudgetMs` 5000).
- [ ] **Step 2:** `pnpm vitest run tests/unit/schedule-generator.test.ts tests/unit/schedule-quality.test.ts` → FAIL.
- [ ] **Step 3:** Implémenter `random.ts`, `quality.ts`, puis `generator.ts`.
- [ ] **Step 4:** Tests → PASS (noter les temps dans le rapport).
- [ ] **Step 5: Commit** `feat: générateur de rotations`

---

### Task 4: Domaine — rencontres de rupture

**Files:**
- Create: `src/domain/schedule/ruptures.ts`
- Test: `tests/unit/schedule-ruptures.test.ts`

**Interfaces:**
- Consumes : types (Task 2), `createRng` (Task 3), `computeTimeline` (Task 2) pour l'heure de début du bloc.
- Produces : `buildRuptureMatches(input: { breakIndex: number; brk: ScheduleBreak; blockStart: string /* ISO */; teams: TeamRef[]; categoryIds: string[]; priorOpponents: [string, string][]; passageMinutes?: number; seed: number }): PlannedMatch[]`
  - `together` → une rencontre par catégorie avec toutes ses équipes (positions 1..n) ;
  - `duels` → paires par catégorie, en évitant `priorOpponents` quand c'est possible ; nombre impair : un trio (rupture = barème gagnant(s), trio autorisé) ;
  - `passages` → une rencontre par catégorie, ordre aléatoire (graine), `plannedAt = blockStart + (position − 1) × passageMinutes` ; `passageMinutes` par défaut = `floor(brk.minutes / nombre d'équipes de la catégorie)` (au moins 1) ; plusieurs catégories passent l'une après l'autre dans le bloc ;
  - `free` → `[]`.
  - `defaultRuptureFormat(activityName: string, stored: RuptureFormat): RuptureFormat` → renvoie `stored` (le pré-réglage vient de la base ; fonction présente pour les ateliers personnalisés sans valeur).

- [ ] **Step 1: Tests** : `together` 2 catégories → 2 rencontres complètes ; `duels` 8 équipes avec 4 paires interdites évitables → aucune paire interdite ; 7 équipes → 2 duels + 1 trio ; `passages` 6 équipes, bloc 30 min → horaires 0, 5, …, 25 min, ordre stable pour une graine ; `free` → vide ; aucune équipe en double, aucune équipe oubliée.
- [ ] **Step 2:** FAIL. **Step 3:** implémenter. **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat: rencontres des ruptures (ensemble, duels, passages)`

---

### Task 5: Domaine — conflits et éditions manuelles

**Files:**
- Create: `src/domain/schedule/conflicts.ts`, `src/domain/schedule/edits.ts`
- Test: `tests/unit/schedule-conflicts.test.ts`, `tests/unit/schedule-edits.test.ts`

**Interfaces:**
- Consumes : types (Task 2), `evaluateRotation` (Task 3).
- Produces :
  - `type Conflict = { level: "blocking" | "warning"; code: "TEAM_TWICE_IN_ROUND" | "WORKSHOP_TWICE_IN_ROUND" | "CATEGORY_MIX" | "TRIO_NOT_ALLOWED" | "REPEATED_OPPONENT" | "UNVISITED_WORKSHOP" | "REST_IMBALANCE" | "TEAM_NOT_ELIGIBLE" | "TEAM_MISSING"; round?: number; workshopId?: string; teamIds: string[]; message: string }` (messages en français)
  - `detectConflicts(draft: ScheduleDraft, ctx: { teams: TeamRef[]; workshops: WorkshopRef[] }): Conflict[]` — bloquants = règles de `save_schedule` ; `TEAM_NOT_ELIGIBLE` (équipe `rejected`/`pending`/`waitlisted` au planning) bloquant ; `TEAM_MISSING` (équipe `confirmed`/`present` absente) avertissement.
  - Éditions pures (renvoient un nouveau `ScheduleDraft`, l'original intact) : `swapTeams(draft, round, teamA, teamB)` (échange deux équipes d'un même tour, y compris une équipe au repos) ; `moveMatch(draft, round, fromWorkshopId, toWorkshopId)` (vers un atelier libre ou en échangeant avec la rencontre présente) ; `setRest(draft, round, teamId)` (retire l'équipe de sa rencontre ; rencontre à 1 équipe supprimée) ; `pairWithRest(draft, round, teamId, workshopId)` (crée une rencontre avec une équipe au repos sur un atelier libre).
  - `type History = { past: ScheduleDraft[]; present: ScheduleDraft; future: ScheduleDraft[] }` ; `applyEdit`, `undo`, `redo`.

- [ ] **Step 1: Tests** : chaque code de conflit produit par un cas minimal ; planning Lunéville de référence (converti) → aucun bloquant, aucun avertissement ; `swapTeams` dans des catégories différentes → produit un `CATEGORY_MIX` détecté ; `moveMatch` vers atelier occupé → échange ; `setRest` puis `pairWithRest` → retour à un planning sans conflit ; `undo`/`redo` restaurent exactement.
- [ ] **Step 2:** FAIL. **Step 3:** implémenter. **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat: détection des conflits et éditions du planning`

---

### Task 6: Onglet Planning — assistant, génération, déroulé, enregistrement

**Files:**
- Create: `src/app/espace/tournois/[id]/planning/page.tsx`, `src/app/espace/tournois/[id]/planning/actions.ts`, `src/components/schedule/ScheduleWizard.tsx`, `src/components/schedule/TimelineEditor.tsx`, `src/components/schedule/generate.worker.ts`, `src/lib/schedule/load.ts`
- Modify: `src/app/espace/tournois/[id]/layout.tsx` (onglet « Planning » + ligne de la liste de contrôle « Planning publié »), `src/app/espace/tournois/[id]/ateliers/*` (case « En rotation » par atelier ; pour un atelier de rupture, format par défaut affiché)
- Test: `tests/unit/schedule-load.test.ts` (mise en forme pure des données chargées), test e2e en Task 8

**Interfaces:**
- Consumes : Tasks 1 à 5.
- Produces :
  - `loadScheduleContext(tournamentId): Promise<{ tournament; teams: TeamRef[]; workshops: WorkshopRef[]; categories; draft: ScheduleDraft | null; revision: number; publishedVersion: number; publishedAt: string | null; status: "draft" | "published" | "none" }>` (serveur, chargé seulement)
  - Actions serveur : `saveSchedule(tournamentId, expectedRevision, draft)` (zod sur la forme, puis RPC ; renvoie nouvelle révision ou message d'erreur traduit) ; `publishSchedule(tournamentId, expectedRevision, snapshot)` ; `unpublishSchedule(tournamentId)`.
  - `buildSnapshot(draft, ctx): PublishedSnapshot` (pur, dans `src/domain/schedule/snapshot.ts`) : jours, entrées de déroulé avec horaires (Task 2), rencontres avec numéros/noms d'équipes, libellés d'ateliers et de terrains, catégories — **aucune donnée de joueur·se**. Testé dans `tests/unit/schedule-snapshot.test.ts`.
- Comportement : premier passage → assistant (spec §6.0, 5 écrans ; étapes sans objet sautées : jours si tournoi d'un jour, impair si aucun effectif impair) → génération dans `generate.worker.ts` (rotation puis ruptures ; indicateur « Génération… » ; rapport de qualité affiché : adversaires répétés, passages min/max, repos min/max, avertissement de capacité) → déroulé éditable (`TimelineEditor` : jours, horaires, blocs, format de rupture, alerte `dayOverrun` avec ses deux suggestions applicables en un clic) → « Enregistrer » (révision). Si `SCHEDULE_STALE` : message « Le planning a été modifié ailleurs, rechargez la page » sans perte de la saisie locale (proposer de la copier).

- [ ] **Step 1: Tests unitaires** `buildSnapshot` (aucune clé de joueur·se, horaires présents, numéros d'équipes) et mise en forme de `loadScheduleContext`.
- [ ] **Step 2:** FAIL. **Step 3:** implémenter pages, composants, worker, actions.
- [ ] **Step 4:** `pnpm lint && pnpm typecheck && pnpm test:unit && pnpm build` → PASS ; capture d'écran Playwright de l'assistant et du déroulé jointe au rapport.
- [ ] **Step 5: Commit** `feat: onglet Planning (assistant, génération, déroulé)`

---

### Task 7: Grille d'ajustement, publication, vue staff

**Files:**
- Create: `src/components/schedule/RotationGrid.tsx`, `src/components/schedule/QualityPanel.tsx`
- Modify: `src/app/espace/tournois/[id]/planning/*`, `src/app/staff/page.tsx` (bloc « Planning » en lecture seule via `staff_schedule`)
- Test: unitaires des sélecteurs de la grille si extraits (`tests/unit/schedule-grid.test.ts`)

**Interfaces:**
- Consumes : `detectConflicts`, éditions et `History` (Task 5), actions (Task 6).
- Comportement :
  - Grille tours × ateliers (une ligne par tour, intertitres de jour et de pause ; colonne « Au repos ») ; filtre par catégorie ; clic sur une équipe puis sur une autre du même tour → échange ; clic sur une rencontre puis sur une case du même tour → déplacement/échange ; actions « Mettre au repos » / « Faire jouer » ; conflits surlignés (rouge bloquant, orange avertissement) avec liste cliquable ; Annuler / Rétablir ; « Enregistrer » désactivé tant qu'un conflit bloquant existe.
  - Bandeau de décalage avec les équipes inscrites (`TEAM_MISSING`, `TEAM_NOT_ELIGIBLE`) + « Régénérer » (confirmation : « Les ajustements manuels seront perdus »).
  - Publication : « Publier le planning » (version N+1, date) ; état « Modifié depuis la publication » si révision > révision publiée ; « Dépublier ».
  - Vue staff : grille publiée en lecture seule, par jour, filtrable par atelier.
- [ ] **Step 1: Tests** unitaires des fonctions de sélection extraites (état de sélection → édition appelée).
- [ ] **Step 2:** FAIL. **Step 3:** implémenter.
- [ ] **Step 4:** `pnpm lint && pnpm typecheck && pnpm test:unit && pnpm build` → PASS ; captures (grille bureau + téléphone, vue staff) jointes au rapport.
- [ ] **Step 5: Commit** `feat: ajustement manuel, publication et vue staff du planning`

---

### Task 8: Parcours bout en bout, documentation, mise en production

**Files:**
- Modify: `tests/e2e/tournament-flow.spec.ts` (ou `tests/e2e/schedule.spec.ts`), `docs/deploiement.md`
- [ ] **Step 1: E2E** (Supabase local) : chargé → onglet Planning → assistant (1 jour) → génération (16 équipes de test, 8 ateliers) → rapport sans adversaire répété → échange de deux équipes → conflit affiché → annuler → enregistrer → publier → `public_schedule` (appel RPC) renvoie la version 1 → vue staff affiche la grille ; tournoi de 2 jours : scénario « Rotation répartie sur 2 jours » → deux jours affichés.
- [ ] **Step 2:** Toute la suite e2e → PASS.
- [ ] **Step 3:** `docs/deploiement.md` : migration `20261205000900`.
- [ ] **Step 4: Commit** `test(e2e)+docs: module 3a`
- [ ] **Step 5 (contrôleur, après relecture finale) :** appliquer `20261205000900` en production via l'API de gestion, vérifier droits et lecture publique, PR puis fusion sur demande du porteur.

---

## Hors de ce plan
Module 3b (plan du site, pages publiques équipe / atelier / grille avec QR, PDF A4, fiche d'inscription papier) : plan séparé, après 3a. Saisie des résultats (module 4).
