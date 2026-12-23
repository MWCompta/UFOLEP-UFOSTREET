# Rencontres entre catégories — plan de réalisation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** permettre à l'organisateur de regrouper librement des catégories en groupes de rencontre (première phase seulement, ou jusqu'à la fin), sans rien changer pour un tournoi sans fusion.

**Architecture :**
- Chaque catégorie appartient à un **groupe de rencontre** (`play_groups`). Invariant clé : **le groupe d'une catégorie seule a pour identifiant celui de la catégorie**. Les données existantes (`matches.category_id`, `tie_draws.category_id`, `final_brackets.category_id`, instantanés publiés) restent donc valides telles quelles : leur valeur est aussi l'identifiant du groupe ou de l'unité.
- Le planning (génération, contrôles, ruptures, catégories par jour) et le classement raisonnent par groupe (`groupId`). La catégorie reste sur l'équipe : badge et filtre.
- La phase finale raisonne par **unité de qualification** (`unitId`) : le groupe s'il est fusionné jusqu'à la fin (`finals_merged`), sinon la catégorie. Pour une catégorie seule, unité = groupe = catégorie.

**Tech Stack :** Next.js 16 (lire `node_modules/next/dist/docs/` avant le code Next, voir AGENTS.md), React 19, TypeScript, Tailwind 4, zod 4, Supabase Postgres (RLS, RPC), Vitest, Playwright, pnpm.

**Spec :** `docs/superpowers/specs/2026-12-23-rencontres-intercategories-design.md`

## Global Constraints

- Cloudflare Workers : 10 ms de calcul par requête ; génération uniquement dans le Web Worker.
- Ne jamais modifier une migration déjà en production (≤ `20261224001300`). Nouvelles migrations : `supabase/migrations/20261225001400_play_groups.sql` (Tâche 3) et `supabase/migrations/20261225001500_finals_units.sql` (Tâche 4). Elles peuvent remplacer des fonctions existantes (`create or replace`, ou `drop` + `create` si la signature change).
- Compatibilité : la migration est appliquée **avant** la fusion. Le code en ligne avant fusion doit continuer de fonctionner après la migration : ne pas supprimer ni renommer de colonne lue par le code actuel ; `matches.category_id` reste rempli pour les rencontres d'un groupe d'une seule catégorie (= identifiant du groupe), et devient `null` seulement pour un groupe fusionné.
- Invariant : `play_groups.id = tournament_categories.id` pour tout groupe d'une seule catégorie (créé par déclencheur à l'insertion d'une catégorie ; rétabli quand une catégorie quitte un groupe fusionné). Un groupe fusionné a un identifiant neuf.
- Base de données : RLS partout ; `revoke all` puis `grant` explicite ; fonctions `security definer set search_path = ''` ; erreurs P0001 dont le message est un code traduit dans `src/lib/tournaments/errors.ts` ; journal d'audit avec des identifiants seulement.
- Nouveaux codes et textes :
  - `PLAY_GROUPS_INVALID` : « Composition des groupes invalide : chaque catégorie doit appartenir à un seul groupe. »
  - `PLAY_GROUPS_SCHEDULE_EXISTS` : « Un planning est enregistré : confirmez sa suppression pour changer les groupes. »
  - `PLAY_GROUPS_LOCKED` : « Le tournoi a commencé (résultat saisi ou créneau lancé) : les groupes ne peuvent plus changer. »
  - `PLAY_GROUPS_QUALIFIED` : « Une catégorie de ce groupe est qualifiée pour la phase finale : l'option de fusion ne peut plus changer. »
  - `SCHEDULE_GROUP_SPLIT_DAY` : « Les catégories d'un même groupe doivent jouer les mêmes jours. »
  - `SCHEDULE_CATEGORY_MIX` garde son code ; nouveau texte : « Une équipe est placée dans une rencontre d'un autre groupe. »
- Textes d'interface : section « Rencontres entre catégories » ; options « Première phase seulement » (défaut) et « Jusqu'à la fin » ; nom d'un groupe = libellés de ses catégories joints par « + » dans l'ordre de `sort_order` ; confirmation « Le planning enregistré sera supprimé : il faudra le régénérer. » ; rappel page Format : « Un groupe fusionné jusqu'à la fin qualifie autant d'équipes qu'une catégorie seule, quelle que soit leur catégorie. »
- Tournoi sans fusion : plannings, classements, tableaux finaux, écrans et PDF identiques à aujourd'hui (aucun libellé de groupe affiché quand le groupe n'a qu'une catégorie).
- Mobile d'abord pour la composition des groupes et le classement.
- `.env.local` pointe vers le projet hébergé : le déplacer pendant le build et l'e2e, puis le remettre.

## Review Focus

1. Un tournoi existant (publié, avec résultats, qualifié) doit s'afficher et fonctionner à l'identique après la migration : classement, table de marque, phase finale, instantanés publiés anciens (sans `groupId`).
2. Fusion Mixte + Féminine « première phase seulement » : les qualifiés de Féminine sont pris dans l'ordre du classement du groupe filtré sur Féminine, rang préliminaire = rang dans Féminine.
3. Catégories par jour : une journée qui contient Mixte sans Féminine (fusionnées) est refusée par la base (`SCHEDULE_GROUP_SPLIT_DAY`) et par l'assistant.
4. Changer les groupes après un planning enregistré, sans résultat ni créneau lancé, avec confirmation : planning vidé (rencontres, brouillon, version publiée) ; sans confirmation : `PLAY_GROUPS_SCHEDULE_EXISTS` et rien n'est écrit.
5. Une équipe changée de catégorie après planification vers une catégorie d'un autre groupe : le prochain enregistrement du planning est refusé (`SCHEDULE_CATEGORY_MIX`), pas accepté en silence.

---

### Task 1: Domaine — groupes, génération et instantané par groupe

**Files:**
- Create: `src/domain/schedule/groups.ts`
- Modify: `src/domain/schedule/types.ts`, `generator.ts`, `capacity.ts`, `conflicts.ts`, `quality.ts`, `ruptures.ts`, `rest.ts`, `snapshot.ts`, `rotation-utils.ts` (selon les usages de `categoryId`)
- Modify: `src/lib/schedule/build.ts`, `generate.ts`, `rest-plan.ts`, `load.ts`, `published.ts`
- Test: `tests/unit/schedule-groups.test.ts` + tests existants du planning

**Interfaces:**
- Produces :
  - `type PlayGroup = { id: string; categoryIds: string[]; finalsMerged: boolean }` (`groups.ts`).
  - `groupOf(groups: PlayGroup[], categoryId: string): string` — identifiant du groupe ; si la catégorie n'est dans aucun groupe, renvoie `categoryId` (groupe seul implicite).
  - `groupLabel(group: PlayGroup, categories: { id: string; label: string; sortOrder?: number }[]): string` — libellés joints par « + » (`" + "`) dans l'ordre de `sortOrder`.
  - `unitOf(groups: PlayGroup[], categoryId: string): string` — `groupOf` si le groupe a `finalsMerged` et plus d'une catégorie, sinon `categoryId`.
  - `TeamRef.groupId: string` (nouveau champ obligatoire, rempli au chargement par `groupOf`).
  - `PlannedMatch.groupId: string` remplace `PlannedMatch.categoryId` (le nom `categoryId` disparaît de `PlannedMatch`).
  - `ScheduleDraft` inchangé hormis `matches` ; `ScheduleDay.categoryIds` reste une liste de catégories.
  - `SnapshotMatch.groupId: string`, `SnapshotMatch.groupLabel: string` ; `SnapshotMatch.categoryId` / `categoryLabel` deviennent facultatifs (présents seulement pour un groupe d'une seule catégorie, pour les lecteurs anciens).
  - `PublishedSnapshot.categories[]` : `{ id, label, groupId }` (`groupId` facultatif à la lecture : absent = `id`). Aucune nouvelle clé de premier niveau (`SNAPSHOT_KEYS` inchangé : `publish_schedule` vérifie ces clés).
  - `SnapshotContext` reçoit `groups: PlayGroup[]`.
  - Lecture d'un instantané ancien (`published.ts`, zod) : un `match` sans `groupId` prend `groupId = categoryId`, `groupLabel = categoryLabel`.

- [ ] **Step 1 : tests en échec** dans `tests/unit/schedule-groups.test.ts` :
  - `groupOf` : catégorie dans un groupe fusionné → id du groupe ; catégorie absente → elle-même.
  - `unitOf` : groupe fusionné `finalsMerged: true` → groupe ; `finalsMerged: false` → catégorie.
  - `groupLabel` → « Mixte + Féminine » avec `sortOrder` Mixte 0, Féminine 1.
  - `generateSchedule` sur 10 équipes Mixte + 2 Féminine, groupe fusionné : toutes les rencontres ont `groupId` du groupe ; au moins une rencontre mêle une équipe Mixte et une Féminine ; aucune équipe Féminine n'est au repos plus que les autres (écart de repos ≤ 1).
  - Même entrée sans groupe (deux groupes implicites) : résultat identique (`toStrictEqual`) à la génération avant cette tâche, à `groupId = categoryId` près.
  - `capacityNotice` / avertissement « équipe seule » : 1 équipe Féminine fusionnée avec Mixte n'est pas signalée seule.
  - `buildSnapshot` avec groupe fusionné : `matches[].groupId`, `groupLabel` « Mixte + Féminine », pas de `categoryId` ; sans fusion : `categoryId` présent et égal à `groupId`.
  - Lecture zod d'un instantané ancien (sans `groupId`) : `groupId` = `categoryId`.
- [ ] **Step 2 :** `pnpm vitest run tests/unit/schedule-groups.test.ts` → FAIL.
- [ ] **Step 3 :** créer `groups.ts` ; remplacer `categoryId` par `groupId` dans `PlannedMatch` et dans tout le domaine du planning (générateur, capacité, conflits, ruptures, recalcul) : l'unité de jeu est `TeamRef.groupId`. `detectConflicts` signale `SCHEDULE_CATEGORY_MIX` quand une équipe n'est pas du `groupId` de la rencontre. Le contrôle « catégories du jour » vérifie qu'un groupe joue entier ou pas du tout (`SCHEDULE_GROUP_SPLIT_DAY`, bloquant). `load.ts` lit `play_group_id` des rencontres (colonne de la Tâche 3 : en attendant, `category_id`) et remplit `TeamRef.groupId` à partir des groupes chargés.
- [ ] **Step 4 :** `pnpm vitest run tests/unit/schedule-groups.test.ts` → PASS ; `pnpm test:unit && pnpm typecheck && pnpm lint` → verts (adapter les tests existants au renommage `categoryId` → `groupId` des rencontres, sans changer leurs attendus).
- [ ] **Step 5 :** commit `feat: groupes de rencontre dans le domaine du planning`.

### Task 2: Classement par groupe, filtre par catégorie, unités de qualification

**Files:**
- Modify: `src/domain/ranking/standings.ts`, `src/lib/results/schemas.ts`, `src/lib/results/public-standings.ts`, `src/lib/results/table.ts`, `src/lib/finals/views.ts` (`qualificationOrder`)
- Test: `tests/unit/standings-groups.test.ts` + tests existants

**Interfaces:**
- Consumes : `PlayGroup`, `groupOf`, `unitOf` (Tâche 1) ; `SnapshotMatch.groupId`.
- Produces :
  - `ResultRow.groupId` remplace `ResultRow.categoryId`.
  - `computeStandings(input): Record<string, StandingRow[]>` indexé par **groupId** ; `StandingRow.categoryId: string` (nouveau).
  - `StandingInput.draws` indexé par groupId (le tirage d'égalité est celui du groupe).
  - `filterByCategory(rows: StandingRow[], categoryId: string): StandingRow[]` — garde les lignes de la catégorie, `rank` renuméroté 1..n dans l'ordre, ex æquo conservés (même rang si même rang d'origine).
  - `qualificationRanking(standings: Record<string, StandingRow[]>, groups: PlayGroup[], unitId: string): StandingRow[]` — classement de l'unité : celui du groupe si l'unité est un groupe, sinon `filterByCategory` du groupe de la catégorie.
  - `restSlots` : une équipe est au repos dans un tour où **son groupe** joue (et plus « sa catégorie »).

- [ ] **Step 1 : tests en échec** dans `tests/unit/standings-groups.test.ts` :
  - Groupe Mixte + Féminine, 3 tours joués : un seul tableau, clé = id du groupe, 12 lignes, chacune avec son `categoryId`.
  - `filterByCategory(rows, féminine)` : 2 lignes, rangs 1 et 2, mêmes points que dans le groupe.
  - `qualificationRanking` pour l'unité Féminine (groupe `finalsMerged: false`) = filtre Féminine ; pour un groupe `finalsMerged: true` = les 12 lignes.
  - Repos : dans un groupe fusionné à nombre impair, l'équipe au repos d'un tour reçoit `REST_POINTS` même si sa catégorie seule n'aurait pas joué ce tour.
  - Sans fusion : `computeStandings` donne exactement les tableaux actuels (clés = ids de catégories).
- [ ] **Step 2 :** `pnpm vitest run tests/unit/standings-groups.test.ts` → FAIL.
- [ ] **Step 3 :** implémenter ; les schémas zod (`results/schemas.ts`, `public-standings.ts`) acceptent `groupId` sur les rencontres et `groupId` facultatif sur les catégories, avec le même repli que la Tâche 1 pour les anciens instantanés.
- [ ] **Step 4 :** PASS ; `pnpm test:unit && pnpm typecheck && pnpm lint`.
- [ ] **Step 5 :** commit `feat: classement par groupe et filtre par catégorie`.

### Task 3: Base — groupes de rencontre, planning et classement par groupe

**Files:**
- Create: `supabase/migrations/20261225001400_play_groups.sql`
- Modify: `src/lib/tournaments/errors.ts`
- Test: `tests/db/play-groups.test.ts` ; adapter `tests/db/schedule*.test.ts`, `tests/db/grants.test.ts`

**Interfaces:**
- Produces :
  - Table `public.play_groups (id uuid primary key, tournament_id uuid not null references tournaments on delete cascade, finals_merged boolean not null default false)` ; RLS : lecture par qui gère le tournoi ; aucune écriture directe.
  - `tournament_categories.play_group_id uuid not null references play_groups` (rempli à la migration avec `id` de la catégorie, en créant le groupe seul correspondant) ; déclencheur à l'insertion d'une catégorie : crée le groupe seul `id = category.id`. Suppression d'une catégorie : supprime son groupe s'il devient vide ; un groupe fusionné réduit à une catégorie redevient le groupe seul de cette catégorie.
  - `matches.play_group_id uuid not null` (rempli = `category_id`) ; `matches.category_id` devient nullable : rempli seulement pour un groupe d'une seule catégorie.
  - `tie_draws` : clé `(tournament_id, play_group_id)` (colonne ajoutée, remplie = `category_id`) ; `category_id` nullable.
  - RPC `set_play_groups(p_tournament_id uuid, p_groups jsonb, p_clear_schedule boolean default false) returns void` — `p_groups` = `[{ "categoryIds": [uuid...], "finalsMerged": bool }]`, couvrant chaque catégorie du tournoi exactement une fois (sinon `PLAY_GROUPS_INVALID`). Ordre des contrôles : droits (`FORBIDDEN`) ; verrou du tournoi `for update` ; si la composition change : résultat saisi ou créneau lancé → `PLAY_GROUPS_LOCKED` ; planning enregistré et `p_clear_schedule` faux → `PLAY_GROUPS_SCHEDULE_EXISTS` ; sinon suppression du planning (rencontres, brouillon, version publiée) dans la même transaction. Changement de `finalsMerged` d'un groupe dont une catégorie est qualifiée → `PLAY_GROUPS_QUALIFIED`. Audit `play_groups.set` (ids, nombre de groupes, planning supprimé oui/non).
  - Remplacées pour raisonner par groupe : `save_schedule` (contrôle `SCHEDULE_CATEGORY_MIX` : équipe hors du groupe de la rencontre ; `SCHEDULE_GROUP_SPLIT_DAY` : une journée contient une partie seulement d'un groupe ; écrit `play_group_id`, et `category_id` seulement pour un groupe seul), `save_schedule_rest` (mêmes règles, `_frozen_break_indexes` : bloc d'une unité qualifiée), `create_free_match` (équipes d'un même groupe), `set_tie_draw` (paramètre `p_category_id` interprété comme identifiant de groupe : signature inchangée), `_results_payload` (rencontres avec `play_group_id`), lectures publiques et staff qui renvoient des rencontres, `duplicate_tournament` (copie les groupes et `finals_merged`).
  - `public_schedule` / `staff_schedule` : renvoient aussi `groups` (`[{ id, categoryIds, finalsMerged }]`) si le code de lecture en a besoin.

- [ ] **Step 1 : tests en échec** dans `tests/db/play-groups.test.ts` :
  - Après migration, tout tournoi existant : chaque catégorie a `play_group_id = id` ; chaque rencontre a `play_group_id = category_id`.
  - `set_play_groups` fusionnant Mixte + Féminine sans planning : un groupe neuf, les deux catégories y pointent.
  - Même appel avec planning enregistré et `p_clear_schedule = false` → `PLAY_GROUPS_SCHEDULE_EXISTS`, rien n'a changé ; avec `true` → rencontres, brouillon et version publiée supprimés.
  - Après un résultat saisi ou un créneau lancé → `PLAY_GROUPS_LOCKED`.
  - Composition qui oublie ou double une catégorie → `PLAY_GROUPS_INVALID`.
  - Séparer le groupe : chaque catégorie retrouve un groupe d'id égal au sien.
  - `save_schedule` : rencontre de groupe fusionné avec une équipe Mixte et une Féminine acceptée (`category_id` null, `play_group_id` du groupe) ; équipe d'un autre groupe → `SCHEDULE_CATEGORY_MIX` ; journée avec Mixte sans Féminine → `SCHEDULE_GROUP_SPLIT_DAY`.
  - Review Focus 5 : équipe passée dans une catégorie d'un autre groupe après planification → l'enregistrement suivant est refusé (`SCHEDULE_CATEGORY_MIX`).
  - Droits : `set_play_groups` exécutable par `authenticated`, pas par `anon` ; `play_groups` non modifiable directement.
- [ ] **Step 2 :** `pnpm supabase db reset && pnpm test:db` → FAIL sur le nouveau fichier.
- [ ] **Step 3 :** écrire la migration ; ajouter les codes et textes dans `errors.ts` ; adapter les lectures TS (`load.ts`, `published.ts`) à `play_group_id`.
- [ ] **Step 4 :** `pnpm supabase db reset && pnpm -s tsx scripts/e2e-setup.ts && pnpm test:db && pnpm test:unit && pnpm typecheck && pnpm lint` → verts.
- [ ] **Step 5 :** commit `feat: groupes de rencontre en base`.

### Task 4: Base et domaine — phase finale par unité de qualification

**Files:**
- Create: `supabase/migrations/20261225001500_finals_units.sql`
- Modify: `src/lib/finals/*`, `src/app/staff/table/finals-actions.ts`, composants qui appellent les RPC de phase finale
- Test: `tests/db/finals-units.test.ts` ; adapter `tests/db/finals*.test.ts`, `tests/unit/finals*.test.ts`

**Interfaces:**
- Consumes : `play_groups.finals_merged`, `unitOf`, `qualificationRanking` (Tâches 1–3).
- Produces :
  - Unité de qualification : identifiant de groupe si `finals_merged` et groupe de plus d'une catégorie, sinon identifiant de catégorie. Fonction SQL `_unit_of_category(p_category_id uuid) returns uuid` et `_unit_categories(p_tournament_id uuid, p_unit_id uuid) returns uuid[]` (internes, aucun droit).
  - `final_brackets` et `final_matches` : la colonne `category_id` porte l'identifiant de l'unité ; la contrainte de clé étrangère vers `tournament_categories` est remplacée par un contrôle (déclencheur) que la valeur est une unité valide du tournoi. Les lignes existantes restent valides (unité = catégorie).
  - Les RPC de phase finale (`final_qualify`, `final_cancel`, `final_save_period`, `final_finish`, `final_forfeit`, `final_reopen`, `live_launch_final`) gardent leur signature ; `p_category_id` est interprété comme identifiant d'unité. `_category_qualified` devient « unité qualifiée » : une catégorie est verrouillée si son unité est qualifiée.
  - `final_qualify` : éligibles = équipes des catégories de l'unité ; rang préliminaire = rang dans `qualificationRanking` de l'unité ; en mode « première phase seulement », qualification possible seulement quand toutes les rencontres **du groupe** sont réglées (spec § 5.4, règle retenue).
  - `public_finals` : une entrée par unité, avec `unitId`, `label` (nom de catégorie, ou nom du groupe), et pour chaque équipe son `categoryId`.

- [ ] **Step 1 : tests en échec** dans `tests/db/finals-units.test.ts` :
  - Groupe Mixte + Féminine `finals_merged = true` : `final_qualify(groupe)` avec 4 qualifiés pris dans les 12 → accepté ; `final_qualify(Mixte)` → refusé (`FINAL_INVALID` ou code existant équivalent).
  - `finals_merged = false` : `final_qualify(Féminine)` avec rang préliminaire = rang dans Féminine ; refusé tant qu'une rencontre du groupe n'est pas réglée.
  - Unité qualifiée : `save_schedule_rest` refuse de toucher le groupe (verrou existant, par unité).
  - Tournoi existant qualifié avant migration : `public_finals` inchangé (même contenu, plus `unitId` = id de catégorie).
- [ ] **Step 2 :** `pnpm supabase db reset && pnpm test:db` → FAIL.
- [ ] **Step 3 :** écrire la migration ; adapter `src/lib/finals` (schéma zod de `public_finals`, `qualificationOrder` → `qualificationRanking`) et les actions.
- [ ] **Step 4 :** `pnpm supabase db reset && pnpm -s tsx scripts/e2e-setup.ts && pnpm test:db && pnpm test:unit && pnpm typecheck && pnpm lint` → verts.
- [ ] **Step 5 :** commit `feat: phase finale par unité de qualification`.

### Task 5: Interface — composition des groupes et planning

**Files:**
- Create: `src/components/categories/PlayGroupsEditor.tsx`
- Modify: `src/app/espace/tournois/[id]/categories/page.tsx` et `actions.ts` (action `savePlayGroups(tournamentId, groups, clearSchedule)`), `src/components/schedule/ScheduleWizard.tsx` (catégories par jour présentées par groupe), `RotationGrid.tsx`, `PlanningDocuments.tsx`, `src/components/public-schedule/ScheduleGrid.tsx`, `src/lib/pdf/global-grid.ts`, `src/lib/schedule/views.ts`, `grid.ts`
- Test: `tests/unit/play-groups-editor.test.ts` (logique pure de composition), tests d'actions

**Interfaces:**
- Consumes : `set_play_groups`, `PlayGroup`, `groupLabel`.
- Produces : `composeGroups(categories, groups, action): PlayGroup[]` (pur, dans `src/lib/tournaments/play-groups.ts`) avec actions `{ kind: "merge"; categoryIds }`, `{ kind: "split"; groupId }`, `{ kind: "finals"; groupId; merged: boolean }`.

- [ ] **Step 1 : tests en échec** : `composeGroups` fusionne 2 catégories sur 3 (la 3e reste seule, id = son id) ; scinder rend des groupes seuls d'id = catégorie ; `finals` ne s'applique qu'à un groupe d'au moins 2 catégories ; action `savePlayGroups` passe `p_clear_schedule` et traduit `PLAY_GROUPS_SCHEDULE_EXISTS`.
- [ ] **Step 2 :** FAIL. **Step 3 :** implémenter.
  - Page Catégories : section « Rencontres entre catégories » (liste des groupes, cases pour choisir les catégories à regrouper, bouton « Regrouper », « Séparer », choix « Première phase seulement » / « Jusqu'à la fin »). Si un planning est enregistré : boîte de confirmation « Le planning enregistré sera supprimé : il faudra le régénérer. » puis appel avec `clearSchedule = true`. Mobile d'abord (pas de défilement horizontal à 390 px).
  - Assistant (catégories par jour) : on coche des groupes, pas des catégories isolées ; la journée enregistre toutes les catégories du groupe.
  - Grilles, plannings d'équipe, PDF, écran : libellé du groupe sur la rencontre quand le groupe a plus d'une catégorie ; badge de catégorie sur chaque équipe (couleur stable par `sort_order`) ; rien de nouveau affiché sans fusion.
- [ ] **Step 4 :** `pnpm test:unit && pnpm typecheck && pnpm lint && pnpm build` (`.env.local` de côté) → verts.
- [ ] **Step 5 :** commit `feat: composition des groupes et planning par groupe`.

### Task 6: Interface — classement, table de marque, écran, phase finale

**Files:**
- Modify: `src/components/results/LiveStandings.tsx`, `ScoreTable.tsx`, `TieDraw.tsx`, `FreeMatchForm.tsx`, `src/components/screen/PresenterScreen.tsx`, `ScreenFinals.tsx`, `src/components/finals/FinalsPanel.tsx`, `BracketView.tsx`, `src/app/t/[slug]/*` (classement et finale publics), `src/app/espace/tournois/[id]/format/page.tsx`, `src/lib/live/screen-views.ts`
- Test: tests unitaires des vues (`screen-views`, `finals/views`), tests existants

**Interfaces:**
- Consumes : `computeStandings` par groupe, `filterByCategory`, `public_finals` par unité (Tâches 2 et 4).

- [ ] **Step 1 : tests en échec** sur les vues pures : vue écran d'un groupe fusionné = un tableau « Mixte + Féminine » avec badge par ligne ; filtre Féminine renumérote ; vue finale d'une unité groupe porte le badge par équipe ; sans fusion, vues identiques aux attendus actuels.
- [ ] **Step 2 :** FAIL. **Step 3 :** implémenter :
  - Classement (public, table, écran) : un tableau par groupe, titre = nom du groupe, badge de catégorie par ligne ; filtre par catégorie (puces) sur le classement public et la table.
  - Tirage d'égalité : par groupe. Rencontre libre (table) : équipes du même groupe.
  - Phase finale (table, écran, public) : une section par unité ; badge de catégorie sur les équipes d'une unité groupe ; podium par unité.
  - Page Format : rappel « Un groupe fusionné jusqu'à la fin qualifie autant d'équipes qu'une catégorie seule, quelle que soit leur catégorie. », affiché seulement s'il existe un groupe `finals_merged`.
- [ ] **Step 4 :** `pnpm test:unit && pnpm typecheck && pnpm lint && pnpm build` → verts.
- [ ] **Step 5 :** commit `feat: classement et phase finale par groupe`.

### Task 7: Parcours e2e et documentation

**Files:**
- Create: `tests/e2e/play-groups.spec.ts`
- Modify: `tests/e2e/embeds.spec.ts` (si une nouvelle jointure PostgREST est ajoutée), `docs/deploiement.md`

- [ ] **Step 1 :** e2e (build de production, comme la CI) :
  - Tournoi avec Mixte (10 équipes) et Féminine (2 équipes) ; page Catégories : regrouper Mixte + Féminine, « Première phase seulement ».
  - Générer et publier le planning : une rencontre au moins mêle Mixte et Féminine ; la grille affiche « Mixte + Féminine ».
  - Saisir les résultats d'un tour à la table ; classement public : un tableau de 12 lignes avec badges ; filtre Féminine → 2 lignes rangs 1 et 2.
  - Essayer de changer les groupes après un résultat → message `PLAY_GROUPS_LOCKED`.
  - Cas mobile (Pixel 7) : page Catégories sans défilement horizontal.
- [ ] **Step 2 :** lancer la suite e2e complète sur build de production → verte.
- [ ] **Step 3 :** `docs/deploiement.md` : section « Rencontres entre catégories » — migrations `20261225001400` puis `20261225001500` à appliquer **avant la fusion** ; vérifications : `play_groups` RLS active, `set_play_groups` exécutable par `authenticated` et pas par `anon`, chaque catégorie existante a `play_group_id = id`, chaque rencontre a `play_group_id = category_id`, nombre de `final_brackets` inchangé ; après mise en ligne : page Catégories affiche la section, un tournoi existant s'affiche à l'identique.
- [ ] **Step 4 :** commit `test: parcours e2e des groupes de rencontre, doc de déploiement`.
