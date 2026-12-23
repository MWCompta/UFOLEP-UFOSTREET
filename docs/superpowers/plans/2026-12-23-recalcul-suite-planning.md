# Recalcul de la suite du planning — plan de réalisation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** permettre au chargé de recalculer les tours pas encore commencés avec la liste d'équipes à jour (ajouts sur place, forfaits), avant comme pendant le tournoi, sans toucher à ce qui a commencé.

**Architecture:**
- Une fonction pure calcule le premier tour recalculable F.
- Le générateur existant apprend à partir d'un passé figé et ne place que les tours ≥ F, dans le Web Worker.
- Une nouvelle RPC `save_schedule_rest` revérifie F côté serveur, remplace la suite et, pendant le tournoi, publie dans la même transaction.
- Le classement ne compte de repos à une équipe ajoutée qu'à partir de son premier tour (`fromRound`).

**Tech Stack:** Next.js 16 (lire `node_modules/next/dist/docs/` avant le code Next, voir AGENTS.md), React 19, TypeScript, Tailwind 4, zod 4, Supabase Postgres (RLS, RPC), Vitest, Playwright, pnpm.

**Spec:** `docs/superpowers/specs/2026-12-23-recalcul-suite-planning-design.md`

## Global Constraints

- Cloudflare Workers : 10 ms de calcul par requête ; génération uniquement dans le Web Worker (`src/components/schedule/generate.worker.ts`, `src/lib/schedule/generate.ts`).
- Ne jamais modifier une migration déjà en production. Nouvelle migration : `supabase/migrations/20261224001300_schedule_rest.sql`.
- Base de données :
  - RLS partout ;
  - `revoke all` puis `grant` explicite ;
  - fonctions `security definer set search_path = ''` ;
  - erreurs P0001 dont le message est un code traduit dans `src/lib/tournaments/errors.ts` ;
  - journal d'audit avec des identifiants et des compteurs seulement.
- Équipes du calcul : statut `confirmed` ou `present`. Les équipes `forfait` gardent leurs rencontres figées et sortent des tours recalculés.
- Une catégorie qualifiée pour la phase finale (`final_brackets`) n'est jamais modifiée (`CATEGORY_QUALIFIED`).
- Ateliers fermés (`workshops.closed_at` non nul) : aucune rencontre dans les tours recalculés.
- Blocs de rupture au format `free` : leurs rencontres ne sont jamais supprimées.
- Nouveaux codes d'erreur et textes :
  - `SCHEDULE_ROUND_STARTED` : « Un tour a commencé pendant le calcul : relancez le recalcul. »
  - `SCHEDULE_NOTHING_TO_RECALCULATE` : « Tous les tours ont commencé : rien à recalculer. »
- Mobile d'abord pour le bandeau et le rappel staff.
- `.env.local` pointe vers le projet hébergé : le déplacer pendant le build et l'e2e, puis le remettre.

## Review Focus

1. Un tour lancé puis arrêté au chrono (présent dans `live_state.launched`, sans résultat) doit rester figé, côté navigateur comme côté serveur.
2. Une équipe ajoutée au tour 5 ne doit recevoir aucun point de repos pour les tours 1 à 4, et doit recevoir ses repos normaux à partir du tour 5.
3. Un résultat saisi pendant le calcul, dans un tour ≥ F, doit faire refuser l'enregistrement (`SCHEDULE_ROUND_STARTED`) sans rien écrire.
4. Avec deux jours (scénario `category_per_day`), les tours du jour 2 pas encore lancés sont recalculés, et ceux du jour 1 restent figés.
5. Un forfait déclaré d'avance sur une rencontre future d'une équipe toujours présente disparaît avec la rencontre, et l'avertissement le liste.

---

### Task 1: Domaine — tour figé, changements d'équipes, repos depuis l'arrivée

**Files:**
- Create: `src/domain/schedule/rest.ts`
- Modify: `src/domain/schedule/snapshot.ts` (champ facultatif `fromRound` sur `SnapshotTeam`)
- Modify: `src/domain/ranking/standings.ts` (`restSlots`)
- Test: `tests/unit/schedule-rest.test.ts`, `tests/unit/standings.test.ts`

**Interfaces:**
- Produces :
  - `type LaunchedSlot = { dayIndex: number; kind: "round" | "break"; round?: number | null; breakIndex?: number | null }` : même forme que `public_live.launched`.
  - `firstRecalculableRound(draft: ScheduleDraft, state: { launched: LaunchedSlot[]; lockedRounds: number[]; lockedBreakIndexes: number[] }): number | null`
    - Renvoie le plus petit tour F tel qu'aucun tour ≥ F ne soit lancé ni dans `lockedRounds`.
    - Renvoie `null` si tous les tours sont figés, et 1 si rien n'est figé.
  - `frozenBreakIndexes(draft: ScheduleDraft, state): Set<number>` : blocs lancés, blocs avec un résultat, et blocs au format `free`.
  - `rosterChanges(saved: ScheduleDraft, teams: TeamRef[], qualifiedCategoryIds: string[]): { added: TeamRef[]; removed: TeamRef[]; alone: TeamRef[]; qualifiedTouched: string[] }`
    - `added` : équipes confirmées ou présentes absentes du planning.
    - `removed` : équipes forfait, ou qui ne sont plus confirmées ni présentes, mais encore placées dans un tour ≥ F.
    - `alone` : catégorie réduite à une seule équipe du calcul.
  - `SnapshotTeam.fromRound?: number`, et `StandingsSnapshot.teams` le transmet.

- [ ] **Step 1 : tests en échec**, dans `tests/unit/schedule-rest.test.ts` :
  - `firstRecalculableRound` sur 8 tours :
    - rien de lancé → 1 ;
    - tours 1 à 4 lancés → 5 ;
    - tour 4 lancé puis arrêté, sans résultat → 5 ;
    - résultat au tour 6 seulement → 7 ;
    - les 8 tours lancés → `null`.
  - Deux jours (tours 1 à 4 au jour 0, 5 à 8 au jour 1), jour 0 entièrement lancé → 5.
  - `frozenBreakIndexes` contient un bloc lancé et un bloc `free`, mais pas un bloc après le tour 4 non lancé.
  - `rosterChanges` :
    - une équipe `present` hors planning → `added` ;
    - une équipe `forfeit` placée au tour 6 → `removed` ;
    - une catégorie à une seule équipe → `alone` ;
    - une catégorie qualifiée qui a changé → `qualifiedTouched`.
- [ ] **Step 2 :** `pnpm vitest run tests/unit/schedule-rest.test.ts` → FAIL (module absent).
- [ ] **Step 3 :** implémenter dans `src/domain/schedule/rest.ts`, à partir de `roundsOf` et `dayRoundRanges`.
- [ ] **Step 4 : test en échec**, dans `tests/unit/standings.test.ts` :
  - « une équipe ajoutée au tour 5 n'a pas de repos avant le tour 5 » : snapshot de 8 tours où l'équipe a `fromRound: 5`, est au repos au tour 6 et n'a aucune rencontre aux tours 1 à 4. `restSlots` ne renvoie pour elle que le tour 6.
  - Une équipe sans `fromRound` garde le comportement actuel.
- [ ] **Step 5 :** dans `restSlots`, ignorer les tours `< t.fromRound`. Ajouter `fromRound` facultatif à `SnapshotTeam`. `buildSnapshot` le recopie depuis son contexte (`SnapshotContext.teams` accepte `fromRound?`).
- [ ] **Step 6 :** `pnpm vitest run tests/unit/schedule-rest.test.ts tests/unit/standings.test.ts` → PASS, puis `pnpm test:unit && pnpm typecheck`.
- [ ] **Step 7 :** commit `feat: tour figé, changements d'équipes et repos depuis l'arrivée`.

### Task 2: Génération à partir d'un passé figé

**Files:**
- Modify: `src/domain/schedule/generator.ts`, `src/domain/schedule/quality.ts`, `src/domain/schedule/capacity.ts` (si le minorant en dépend)
- Modify: `src/lib/schedule/generate.ts`, `src/components/schedule/generate.worker.ts`
- Test: `tests/unit/schedule-generator-history.test.ts`, `tests/unit/generate-rest.test.ts`

**Interfaces:**
- Consumes : `firstRecalculableRound` et `frozenBreakIndexes` (Task 1).
- Produces :
  - `type RotationHistory = { matches: PlannedMatch[] }` : les rencontres de rotation figées, tours < F.
  - `RotationInput.history?: RotationHistory`. Quand il est fourni, `rounds` ne contient que les tours ≥ F.
  - Le coût et `evaluateRotation` comptent la journée entière, passé compris : visites, passages, adversaires répétés, repos.
  - Une équipe absente du passé n'est pas pénalisée pour des ateliers qu'elle ne peut plus visiter. Le minorant intègre ce cas.
  - `generateScheduleRest(req: GenerateRequest & { fromRound: number; frozenBreakIndexes: number[]; closedWorkshopIds: string[] }): GenerateResult`
    - `matches` contient les rencontres figées inchangées (rotation < F, ruptures des blocs figés), plus les nouvelles.
    - Ateliers fermés exclus des tours ≥ F.
    - Ruptures des blocs non figés reconstruites avec `rebuildRuptures` et les seules équipes du calcul.
  - Message du worker : `{ kind: "rest", request }`, à côté de la génération actuelle.

- [ ] **Step 1 : tests en échec**, dans `tests/unit/schedule-generator-history.test.ts`, avec des équipes et des ateliers fixes et une graine fixe :
  - Passé de 4 tours : `generateRotation` avec `history` ne renvoie que des rencontres de tours ≥ 5.
  - Aucune paire déjà rencontrée n'est répétée quand une alternative existe : 8 équipes, 4 ateliers, 8 tours.
  - Une équipe ajoutée visite d'abord des ateliers différents les uns des autres.
  - Même entrée → même sortie (déterminisme).
  - `evaluateRotation` avec historique compte une répétition passé/futur.
- [ ] **Step 2 :** `pnpm vitest run tests/unit/schedule-generator-history.test.ts` → FAIL.
- [ ] **Step 3 :** implémenter.
  - L'historique initialise les compteurs du coût : visites, passages, paires, repos.
  - Les mouvements ne portent que sur les tours fournis.
  - Ajuster le minorant pour les équipes arrivées tard ; le constructeur décide comment, voir la spec § 6.
- [ ] **Step 4 : tests en échec**, dans `tests/unit/generate-rest.test.ts` :
  - `generateScheduleRest` garde à l'identique les rencontres figées.
  - Il n'utilise aucun atelier fermé à partir de F.
  - Il reconstruit la rupture d'un bloc non figé en y incluant l'équipe ajoutée et en excluant l'équipe forfait.
  - Il laisse intact un bloc `free`.
  - Avec `fromRound: 1`, le résultat équivaut à `generateSchedule` sur la même graine.
- [ ] **Step 5 :** implémenter `generateScheduleRest` et le message du worker.
- [ ] **Step 6 :** `pnpm vitest run tests/unit/schedule-generator-history.test.ts tests/unit/generate-rest.test.ts` puis `pnpm test:unit && pnpm typecheck && pnpm lint` → PASS.
- [ ] **Step 7 :** commit `feat: génération de la suite du planning à partir du passé`.

### Task 3: Base — `save_schedule_rest` et premier tour des équipes ajoutées

**Files:**
- Create: `supabase/migrations/20261224001300_schedule_rest.sql`
- Modify: `src/lib/tournaments/errors.ts`
- Test: `tests/db/schedule-rest.test.ts`, `tests/db/grants.test.ts`

**Interfaces:**
- Produces :
  - Colonne `teams.schedule_from_round int null check (schedule_from_round >= 1)`. Lue par le chargé, aucune écriture directe : les droits de colonne suivent ceux de `teams`.
  - `save_schedule_rest(p_tournament_id uuid, p_expected_revision int, p_from_round int, p_schedule jsonb, p_snapshot jsonb default null) returns int` : renvoie la nouvelle révision. `p_schedule` a la même forme que pour `save_schedule` ; seules ses rencontres de tour ≥ `p_from_round` et de blocs non figés sont prises en compte.
  - Codes `SCHEDULE_ROUND_STARTED` et `SCHEDULE_NOTHING_TO_RECALCULATE`.

- [ ] **Step 1 : tests en échec**, dans `tests/db/schedule-rest.test.ts`, sur un tournoi `in_progress` publié de 8 tours :
  - Réussite :
    - Tours 1 à 4 lancés (`live_state.launched`), une équipe `present` ajoutée et une équipe passée `forfeit`.
    - L'appel avec `p_from_round = 5` remplace les rencontres des tours 5 à 8 et laisse identiques les identifiants des tours 1 à 4.
    - `schedule_from_round = 5` pour l'équipe ajoutée.
    - Révision + 1 ; `published_snapshot` remplacé ; statut `published`.
  - Refus :
    - `p_from_round = 4` → `SCHEDULE_ROUND_STARTED`.
    - Résultat saisi au tour 6 avant l'appel → `SCHEDULE_ROUND_STARTED`, et rien n'est écrit.
    - Mauvaise révision → `SCHEDULE_STALE`.
    - Une rencontre fournie au tour 3 → `SCHEDULE_INVALID`.
    - Une équipe `forfeit` dans un tour ≥ 5 → `SCHEDULE_INVALID`.
    - Un atelier fermé dans un tour ≥ 5 → `SCHEDULE_INVALID`.
    - Une catégorie qualifiée modifiée → `CATEGORY_QUALIFIED`.
    - Tous les tours lancés → `SCHEDULE_NOTHING_TO_RECALCULATE`.
    - Appel par un utilisateur qui n'est pas chargé → `FORBIDDEN`.
  - Bloc `free` : ses rencontres et leurs résultats sont conservés.
  - Avant le tournoi (statut `registration_open`, aucun lancement) avec `p_snapshot` nul : réussit, et le statut passe à `draft`.
  - Journal : entrée `schedule.rest_saved` sans nom ni motif.
  - Dans `grants.test.ts` : anon refusé, authenticated autorisé.
- [ ] **Step 2 :** `pnpm supabase db reset && pnpm test:db -- schedule-rest` → FAIL.
- [ ] **Step 3 :** écrire la migration et ajouter les deux codes dans `errors.ts`.
  - Calcul de F côté serveur : même règle que `firstRecalculableRound`, depuis `live_state.launched` et `matches.result_locked`.
  - Ordre des contrôles : celui de la spec § 5.6.
  - Pour l'instantané : mêmes contrôles que `publish_schedule`, factorisés dans une fonction interne si possible, sans modifier `publish_schedule`.
  - `fromRound` est ajouté à l'instantané par le navigateur depuis `schedule_from_round`.
- [ ] **Step 4 :** `pnpm supabase db reset && pnpm test:db` → PASS. Re-seed avec `pnpm -s tsx scripts/e2e-setup.ts`.
- [ ] **Step 5 :** commit `feat: enregistrement de la suite du planning`.

### Task 4: Page Planning et rappel staff

**Files:**
- Modify: `src/components/schedule/PlanningWorkspace.tsx`, `src/app/espace/tournois/[id]/planning/page.tsx`, `src/app/espace/tournois/[id]/planning/actions.ts`
- Create: `src/components/schedule/RecalculateRest.tsx` (bandeau et confirmation)
- Modify: `src/app/staff/page.tsx`, `src/app/staff/OnsiteTeam.tsx` (rappel)
- Test: `tests/unit/planning-rest-actions.test.ts`

**Interfaces:**
- Consumes :
  - Task 1 : `firstRecalculableRound`, `frozenBreakIndexes`, `rosterChanges`.
  - Task 2 : worker `{ kind: "rest" }`.
  - Task 3 : RPC `save_schedule_rest`.
- Produces : action `saveScheduleRest(tournamentId: string, expectedRevision: number, fromRound: number, draft: ScheduleDraft, snapshot: PublishedSnapshot | null): Promise<{ ok: true; revision: number } | ActionFailure>`.

- [ ] **Step 1 : tests en échec**, dans `tests/unit/planning-rest-actions.test.ts`, en simulant Supabase comme les autres tests d'actions :
  - L'action transmet `p_from_round` et `p_snapshot`.
  - Elle traduit `SCHEDULE_ROUND_STARTED` avec le texte exact.
  - Elle refuse un `fromRound` < 1 sans appeler la base.
- [ ] **Step 2 :** FAIL, puis implémenter l'action.
- [ ] **Step 3 : page Planning.**
  - La page lit `live_state.launched`, les tours qui ont un résultat, les ateliers fermés, les catégories qualifiées et `schedule_from_round`.
  - Bandeau (spec § 5.5) quand `rosterChanges` n'est pas vide.
  - Bouton « Recalculer la suite du planning », aussi disponible dans « Plus d'actions ».
  - Désactivé avec le texte de `SCHEDULE_NOTHING_TO_RECALCULATE` quand F est nul.
  - Confirmation avec les listes ajoutées, retirées, seules, catégories qualifiées et forfaits d'avance perdus, au texte de la spec § 5.5.
  - Calcul dans le worker, puis déroulé éditable où les tours < F et les blocs figés sont en lecture seule.
  - Pendant le tournoi (F > 1) : bouton « Valider et publier », qui construit l'instantané avec `fromRound` et appelle `saveScheduleRest` avec le snapshot.
  - Avant le tournoi (F = 1) : enregistrer, puis publier comme aujourd'hui.
  - Après un recalcul, les retouches enregistrées passent par `saveScheduleRest`.
- [ ] **Step 4 : rappel staff.**
  - Après une inscription sur place réussie, ou un passage en forfait depuis la page staff, afficher « Le planning doit être recalculé : prévenez le ou la chargé·e du tournoi ».
  - Pour un chargé, ajouter le lien vers la page Planning.
- [ ] **Step 5 :** `pnpm test:unit && pnpm typecheck && pnpm lint && pnpm build` → PASS, avec `.env.local` déplacé puis remis.
- [ ] **Step 6 :** commit `feat: recalcul de la suite du planning depuis la page Planning`.

### Task 5: Parcours e2e et documentation

**Files:**
- Create: `tests/e2e/schedule-rest.spec.ts`
- Modify: `docs/deploiement.md`

- [ ] **Step 1 : e2e sur bureau.**
  - Tournoi publié et commencé : 2 tours lancés et saisis.
  - Inscription sur place d'une équipe et forfait d'une autre.
  - Le bandeau apparaît ; la confirmation liste l'équipe ajoutée avec son handicap.
  - Recalcul, puis « Valider et publier ».
  - Sur `/t/<slug>/planning`, l'équipe ajoutée apparaît à partir du tour 3 et l'équipe forfait n'apparaît plus après le tour 2.
  - Sur `/t/<slug>/classement`, l'équipe ajoutée n'a aucun point tant qu'elle n'a pas joué.
  - La saisie d'un résultat du tour 3 à la table fonctionne juste après : la table n'est pas bloquée.
  - Ajouter un cas mobile : le bandeau est sans défilement horizontal.
- [ ] **Step 2 :** suite complète `pnpm exec playwright test` (tous les projets) → PASS.
- [ ] **Step 3 :** `docs/deploiement.md` : section « Recalcul de la suite du planning », au style de la section Module 5.
  - Migration `20261224001300` à appliquer avant la fusion.
  - Vérifications :
    - droits anon et authenticated sur `save_schedule_rest(uuid, int, int, jsonb, jsonb)` ;
    - colonne `teams.schedule_from_round` présente.
  - Contrôle après mise en ligne.
- [ ] **Step 4 :** lint, typecheck, test:unit, test:db, build → PASS. Commit `test: parcours e2e du recalcul, doc de déploiement`.
