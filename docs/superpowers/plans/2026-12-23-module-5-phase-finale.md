# Module 5 — Phase finale — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** La table de marque qualifie chaque catégorie, conduit le tableau de phase finale en périodes chronométrées, et le classement final s'affiche partout (pages publiques, écran géant).

**Architecture:** Le tableau est construit par une fonction pure à partir de **numéros de tête de série** (1..N) ; le serveur associe les équipes aux têtes de série (ordre du classement envoyé par la table, ou tirage côté serveur) et stocke rencontres et périodes dans des tables propres (`final_brackets`, `final_matches`, `final_periods`, `final_corrections`). Le classement préliminaire est verrouillé par des déclencheurs dès qu'une catégorie est qualifiée. Une RPC anon `public_finals` alimente table, pages et écran (signal Realtime du 4b + relecture 10 s) ; le classement final est calculé dans le navigateur par une fonction pure. Le chrono du 4b reçoit un créneau `final` qui ne touche pas au retard.

**Tech Stack:** Next.js 16 (lire `node_modules/next/dist/docs/`), React 19, TypeScript, Tailwind 4, zod 4, Vitest, Playwright, Supabase (RLS, RPC, Realtime broadcast).

**Spec:** `docs/superpowers/specs/2026-12-23-module-5-phase-finale-design.md` (et 4a : `2026-12-10-module-4a-saisie-classement-design.md`, 4b : `2026-12-13-module-4b-ecran-chrono-imprevus-design.md`).

## Global Constraints

- Cloudflare Workers gratuit : 10 ms de calcul par requête ; classement et tableau calculés dans le navigateur ; lectures publiques directement dans Supabase.
- Migrations ≤ `20261213001100` en production : ne jamais les modifier. Nouvelle migration : `supabase/migrations/20261223001200_finals.sql` ; fonctions existantes redéfinies dedans (même signature) ; procédure ajoutée à `docs/deploiement.md`.
- Conventions base : RLS partout, `revoke all` puis `grant`, fonctions `security definer set search_path = ''`, erreurs `P0001` message = code traduit dans `src/lib/tournaments/errors.ts`, audit sans donnée personnelle.
- Logique métier pure dans `src/domain/` (aucun import React/Next/Supabase), tests exhaustifs.
- Toute lecture PostgREST avec embarquement est ajoutée à `tests/e2e/embeds.spec.ts` ; nouvelles tables reliant `teams`/`tournaments` : relations nommées.
- Aucune donnée de joueur·se, aucun motif, aucun auteur dans `public_finals`, les pages publiques et l'écran.
- Pilotage (qualifier, annuler, composer, saisir, corriger, terminer, forfait, lancer une période) : `_can_score_table` (table `scorekeeper`/`full`, chargé).
- Format « Personnalisé » : hors module [Décidé] (qualification refusée `FINALS_FORMAT_UNSUPPORTED`).
- Catégorie qualifiée = classement préliminaire verrouillé [Décidé] : code `CATEGORY_QUALIFIED`, message « Annulez d'abord la qualification de la catégorie ».
- Un chrono ne démarre jamais sans « Lancer » de la table ; lancer une période ne modifie jamais `day_delays`.
- Mobile d'abord pour le staff (aucun défilement horizontal de page), écran 16:9 lisible à 10 m, français.

## Review Focus

1. Effectif inférieur au format (demi-finales à 3, quarts à 6) → exemptions des meilleures têtes de série, aucune rencontre sans adversaire, places finales cohérentes — tests Task 1 et Task 2.
2. Correction d'une demi-finale qui change le vainqueur alors que la finale a une période lancée → refus `FINAL_NEXT_STARTED` ; si la finale n'a pas commencé → l'équipe de la finale est remplacée — test Task 2.
3. Double clic « Qualifier » ou deux tables qui qualifient en même temps → un seul tableau (`CATEGORY_QUALIFIED` au second) — test Task 2.
4. Saisie tardive d'une rotation, forfait de journée, 11 Story, bonus, tirage ou fermeture d'atelier dans une catégorie qualifiée → refus `CATEGORY_QUALIFIED` ; annulation de la qualification → de nouveau permis — test Task 2.
5. Égalité au cumul avec chaque règle (`preliminary_rank`, `sudden_death`, `extra_time` puis égalité persistante) → vainqueur déterminé, jamais une rencontre terminée sans vainqueur hors poule — tests Task 1 et Task 2.

---

### Task 1: Domaine — tableau, score, places, classement final, gabarits, bonus

**Files:**
- Create: `src/domain/finals/bracket.ts`, `src/domain/finals/score.ts`, `src/domain/finals/placements.ts`, `src/domain/finals/templates.ts`
- Modify: `src/domain/tournament/finals.ts` (champ `templates`), `src/domain/ranking/standings.ts` (bonus)
- Test: `tests/unit/finals-bracket.test.ts`, `tests/unit/finals-score.test.ts`, `tests/unit/finals-placements.test.ts`, `tests/unit/finals.test.ts` (ajouts), `tests/unit/standings.test.ts` (ajouts)

**Interfaces:**
- Produces:
  - `type PeriodMode = "score" | "winner_point"`; `type PeriodTemplate = { label: string; minutes: number /* 1..30 */; mode: PeriodMode; workshopId: string | null }`; `type FinalTemplates = { main: PeriodTemplate[] /* 1..6 */; final: PeriodTemplate[] /* 1..6 */ }`; `periodTemplateSchema`, `finalTemplatesSchema` (zod) ; `DEFAULT_FINAL_TEMPLATES` = main : 2 × `{ "Foot à 5", 6, "score", null }` ; final : `Panna` 3 winner_point, `Match urbain surprise` 3 winner_point, `Basket 3c3` 6 score, `Foot à 5` 6 score.
  - `FinalsConfig.templates: FinalTemplates` (schéma : `.default(DEFAULT_FINAL_TEMPLATES)` pour les configurations déjà stockées ; garde-fou de type mis à jour ; `neutralizeFinals` conserve `templates`).
  - `type Source = { kind: "seed"; seed: number } | { kind: "winner" | "loser"; match: number }` (`match` = index dans `plan.matches`).
  - `type Stage = "main" | "third" | "placement" | "pool"`; `type PlannedFinal = { index: number; round: number; stage: Stage; label: string; a: Source; b: Source; template: "main" | "final"; places: [number, number] | null }` — `places` = places attribuées au vainqueur / perdant (`[1,2]` finale, `[3,4]` petite finale, `[5,6]`…; `null` si la rencontre ne fixe pas de place).
  - `buildBracket(format: Exclude<FinalsFormat, "none" | "custom">, qualifiers: number, opts: { thirdPlace: boolean; placementMatches: boolean }): { matches: PlannedFinal[]; byes: { seed: number; toMatch: number; side: "a" | "b" }[] }` — appariements par classement (1–N, 2–(N−1)…, demi-finales croisées 1/4 contre 2/3 ; quarts 1–8, 4–5, 2–7, 3–6) ; taille = puissance de 2 ≥ qualifiers, têtes de série sans adversaire exemptées (`byes`, aucune rencontre créée) ; `placement_all` : 1–2, 3–4… (impair : la dernière garde sa place, pas de rencontre) ; `final_pool` : tous contre tous (rondes « Ronde k » par méthode du cercle), `stage: "pool"`. Libellés : « Finale », « Petite finale », « Demi-finale 1 », « Quart de finale 2 », « Match pour la 5e place »…, « Poule — ronde 1 ». `template: "final"` pour finale et petite finale, `main` sinon.
  - `type PeriodResult = { mode: PeriodMode; scoreA: number | null; scoreB: number | null; winner: "a" | "b" | null }`; `matchScore(periods: PeriodResult[]): { a: number; b: number; complete: boolean }` (score : scores ajoutés ; winner_point : 1 au vainqueur de la période ; `complete` = toutes saisies).
  - `decideWinner(score: { a: number; b: number }, rule: FinalsConfig["tieBreak"], ctx: { seedA: number; seedB: number; tableWinner: "a" | "b" | null; extraAdded: boolean }): "a" | "b" | "needs_extra" | "needs_table"` — cumul différent → plus haut ; égalité : `preliminary_rank` → meilleure tête de série ; `sudden_death` → `tableWinner` ou `needs_table` ; `extra_time` → `needs_extra` si `!extraAdded`, sinon `tableWinner` ou `needs_table`.
  - `type FinalMatchView = { index: number; stage: Stage; places: [number, number] | null; teamA: string | null; teamB: string | null; winner: string | null; done: boolean; poolPoints?: { a: number; b: number } }`.
  - `finalPlacements(matches: FinalMatchView[], qualifiedSeeds: string[] /* teamId par tête de série */): { teamId: string; place: number; tied: boolean }[] | null` — `null` tant qu'une rencontre n'est pas terminée ; perdants sans match de place d'un même tour : place partagée = première place libre du tour (`tied: true`) ; poule : classement par points puis tête de série.
  - `finalStandings(prelim: StandingRow[], placements: { teamId: string; place: number; tied: boolean }[] | null): (StandingRow & { finalPlace: number; tied: boolean })[]` — placements d'abord (ordre place, puis rang préliminaire), puis les autres équipes dans l'ordre préliminaire avec places suivantes ; `placements` null → préliminaire avec `finalPlace = rank`.
  - `StandingInput.bonus?: Record<string, number>` ajouté aux points ; `StandingRow.bonus: number`.

- [ ] **Step 1: Tests** — `buildBracket("semis", 4, {thirdPlace:true})` → DF1 seeds 1–4, DF2 2–3, finale winners, petite finale losers, places `[1,2]` et `[3,4]` ; `semis` à 3 → seed 1 exempté vers la finale, une seule demi-finale 2–3, pas de petite finale possible sans adversaire (petite finale absente, perdant DF place 3) ; `quarters` 8 avec placementMatches → 4 quarts (1–8, 4–5, 2–7, 3–6), demi croisées, matchs 5–8 et 5e/7e ; `quarters` 6 → seeds 1 et 2 exemptés ; `full_bracket` 5 → taille 8, 3 exemptions ; `placement_all` 5 → 1–2, 3–4, seed 5 sans rencontre ; `final_pool` 4 → 6 rencontres, 3 rondes, chaque paire une fois. `matchScore` gabarit finale : Panna gagné par a, urbain par b, basket 12–9, foot 3–4 → {a:13,b:14}. `decideWinner` pour les trois règles (dont `extra_time` deux fois à égalité → `needs_table`). `finalPlacements` : DF sans petite finale → deux « 3e ex æquo » ; quarts sans placement → quatre « 5e ex æquo » ; poule. `finalStandings` : qualifiés 1–4 placés puis non qualifiés 5.., préliminaire si null. Bonus : +4 sur une équipe change son rang. `finalsConfigSchema.parse(ancienne config sans templates)` → templates par défaut.
- [ ] **Step 2:** `pnpm vitest run tests/unit/finals-bracket.test.ts tests/unit/finals-score.test.ts tests/unit/finals-placements.test.ts tests/unit/finals.test.ts tests/unit/standings.test.ts` → FAIL.
- [ ] **Step 3:** Implémenter.
- [ ] **Step 4:** Mêmes tests → PASS ; `pnpm lint && pnpm typecheck && pnpm test:unit`.
- [ ] **Step 5:** Commit `feat: domaine de la phase finale (tableau, score, places, bonus)`.

### Task 2: Base — tables, RPC de phase finale, verrou, lecture publique

**Files:**
- Create: `supabase/migrations/20261223001200_finals.sql`, `tests/db/finals.test.ts`
- Modify: `src/lib/tournaments/errors.ts`, `tests/db/grants.test.ts`

**Interfaces:**
- Consumes: forme de `PlannedFinal` (Task 1) en JSON : `{ index, round, stage, label, a, b, template, places }`.
- Produces (tables, lecture `authenticated` par le chargé seulement, écriture par RPC) :
  - `final_brackets (tournament_id, category_id, seeds uuid[] /* équipe par tête de série */, prelim_ranks int[], qualified_at, qualified_by)` PK (tournament_id, category_id).
  - `final_matches (id, tournament_id, category_id, idx int, round int, stage text, label text, team_a uuid, team_b uuid, source_a jsonb, source_b jsonb, places int[], winner uuid, decided_by text check in ('score','prelim','table','forfeit'), forfeit_team uuid, shootout_a int, shootout_b int, done boolean default false)` unique (tournament_id, category_id, idx) ; FK `team_a`/`team_b`/`winner` vers `teams` nommées.
  - `final_periods (match_id, idx int, label text, workshop_id uuid null, minutes int 1..30, mode text in ('score','winner_point'), extra boolean, score_a int, score_b int, winner_side text in ('a','b'), launched_at timestamptz, entered_at timestamptz, entered_by uuid)` PK (match_id, idx).
  - `final_corrections (id, match_id, author, at, before jsonb, after jsonb, reason text not null 1..500)`.
  - RPC (toutes `_can_score_table`, verrou `_live_lock` du tournoi) :
    - `final_qualify(p_tournament_id uuid, p_category_id uuid, p_ranked uuid[], p_matches jsonb) returns void` — refus : format `none`/`custom` (`FINALS_FORMAT_UNSUPPORTED`), déjà qualifiée (`CATEGORY_QUALIFIED`), équipe hors catégorie ou ni confirmée ni présente ou doublon (`FINALS_INVALID_TEAMS`), effectif ≠ `qualifiersFor` (`FINALS_INVALID_TEAMS`). Têtes de série : `p_ranked` dans l'ordre, ou mélange `order by random()` si `seeding = 'draw'`. Crée rencontres (byes résolus : équipe placée directement), périodes copiées du gabarit (`finals.templates`).
    - `final_cancel(p_tournament_id uuid, p_category_id uuid)` — refus `FINAL_STARTED` si une période a `launched_at` ou `entered_at`.
    - `final_set_periods(p_match_id uuid, p_periods jsonb)` — 1..6 périodes ; refus `FINAL_STARTED` si la rencontre a une période lancée/saisie.
    - `final_save_period(p_match_id uuid, p_idx int, p_score_a int, p_score_b int, p_winner_side text, p_reason text)` — équipes connues sinon `FINAL_NOT_READY` ; rencontre `done` → motif requis (`CORRECTION_REASON_REQUIRED`), trace `final_corrections`, recalcul du vainqueur ; si le vainqueur change et qu'une rencontre alimentée a une période lancée/saisie → `FINAL_NEXT_STARTED` ; sinon équipe remplacée dans les rencontres alimentées.
    - `final_add_extra(p_match_id uuid)` — seulement règle `extra_time`, toutes périodes saisies, cumul égal, aucune prolongation déjà ajoutée (`FINAL_EXTRA_INVALID`) ; ajoute une période `Prolongation` 3 min `score` `extra = true`.
    - `final_finish(p_match_id uuid, p_winner uuid, p_shootout_a int, p_shootout_b int, p_reason text)` — même règle que `decideWinner` (Task 1, à reproduire en SQL avec les mêmes cas de test) ; `FINAL_WINNER_REQUIRED` si la règle demande la table ; poule : pas de vainqueur, nul permis ; propage vainqueur/perdant aux rencontres dont `source` vise ce `idx` ; rappel sur une rencontre terminée = correction (motif requis, mêmes refus que ci-dessus).
    - `final_forfeit(p_match_id uuid, p_team_id uuid)` — l'adversaire gagne (`decided_by = 'forfeit'`), rencontre terminée, propagation ; les deux forfait → la meilleure tête de série avance.
    - `public_finals(p_slug text) returns jsonb` (anon + authenticated, mêmes conditions que `public_results`) : `{ categories: [{ categoryId, seeds: [{ seed, teamId, prelimRank }], matches: [{ id, idx, round, stage, label, teamA, teamB, sourceA, sourceB, places, winner, decidedBy, forfeitTeam, shootoutA, shootoutB, done, periods: [{ idx, label, workshopId, minutes, mode, extra, scoreA, scoreB, winnerSide, launchedAt, entered }] }] }] }` ; jamais d'auteur ni de motif.
  - Verrou `CATEGORY_QUALIFIED` par déclencheurs `before insert/update/delete` : `match_results` et `match_forfeits` (catégorie de la rencontre), `story_results` et `teams` (changement de `bonus_points`, `status` vers forfait ou `forfeit_at` : catégorie de l'équipe), `tie_draws`, `workshops` (changement de `closed_at` si l'atelier a une rencontre dans une catégorie qualifiée). Fonction commune `_category_qualified(p_tournament_id uuid, p_category_id uuid) returns boolean`.
  - Bonus : `_results_payload` redéfinie, clé `bonus: { [teamId]: number }` (équipes à bonus > 0).
  - Signal : déclencheurs sur `final_brackets`, `final_matches`, `final_periods` réutilisant le signal du 4b (au plus un par transaction).
  - Codes ajoutés à `errors.ts` avec message français : `CATEGORY_QUALIFIED`, `FINALS_FORMAT_UNSUPPORTED`, `FINALS_INVALID_TEAMS`, `FINAL_STARTED`, `FINAL_NOT_READY`, `FINAL_NEXT_STARTED`, `FINAL_EXTRA_INVALID`, `FINAL_WINNER_REQUIRED`.

- [ ] **Step 1: Tests** (`tests/db/finals.test.ts`, gabarit de `tests/db/live.test.ts`) — qualification demi-finales 4 → 4 rencontres, 2 avec équipes, périodes du gabarit ; tirage → têtes de série = permutation ; seconde qualification → `CATEGORY_QUALIFIED` ; équipe d'une autre catégorie → `FINALS_INVALID_TEAMS` ; demi-finales à 3 → finale a déjà le seed 1 ; saisie des périodes puis `final_finish` → finaliste placé ; égalité `preliminary_rank` → meilleure tête de série ; `sudden_death` sans vainqueur → `FINAL_WINNER_REQUIRED` ; `extra_time` → `final_add_extra` puis égalité → table ; correction d'une demi-finale sans motif → refus, avec motif et finale non commencée → équipe remplacée, finale lancée → `FINAL_NEXT_STARTED` ; `final_cancel` après lancement → `FINAL_STARTED`, avant → tableau supprimé ; verrou : `save_match_result`, `declare_day_forfeit`, `save_story_result`, `set_tie_draw`, `set_workshop_closed`, update `teams.bonus_points` → `CATEGORY_QUALIFIED`, de nouveau permis après annulation ; anon : `public_finals` exécutable, tables illisibles ; RPC d'écriture refusées à anon et au staff accueil ; `public_finals` ne contient ni `reason` ni `author`. `grants.test.ts` : nouvelles tables (lecture authenticated, aucun droit anon).
- [ ] **Step 2:** `pnpm test:db` → FAIL.
- [ ] **Step 3:** Écrire la migration et les codes d'erreur.
- [ ] **Step 4:** `pnpm supabase db reset && pnpm test:db` → PASS.
- [ ] **Step 5:** Commit `feat: base de la phase finale (tableau, saisie, verrou, lecture publique)`.

### Task 3: Base — chrono des périodes, bloc de planning, mode d'écran

**Files:**
- Modify: `supabase/migrations/20261223001200_finals.sql`, `tests/db/finals.test.ts`, `tests/db/live.test.ts` (si besoin), `src/domain/schedule/types.ts`, `src/domain/live/clock.ts`, `src/lib/live/schemas.ts`, `src/lib/results/schemas.ts`, `src/app/espace/tournois/[id]/planning/actions.ts`, `src/components/schedule/TimelineEditor.tsx`, `src/lib/tournaments/errors.ts`
- Test: `tests/unit/live-clock.test.ts` (ajouts)

**Interfaces:**
- Produces:
  - `live_state.slot_kind` accepte `'final'` ; nouvelle colonne `final_slots jsonb` (`[{ matchId, idx }]`) ; contrainte `live_state_slot_check` adaptée.
  - `live_launch_final(p_tournament_id uuid, p_day_index int, p_slots jsonb) returns void` — chaque couple = prochaine période non lancée ni saisie d'une rencontre prête non terminée du tournoi (sinon `LIVE_INVALID_SLOT`) ; `play_seconds = slot_seconds = max(minutes) × 60` ; pose `launched_at` ; ne modifie ni `day_delays` ni `launched` ; créneau précédent remplacé comme `live_launch`. Pause/reprise/arrêt existants fonctionnent tels quels.
  - `public_live` redéfinie : `state.slot.kind` peut valoir `final` (round/breakIndex null), `state.finalSlots: { matchId, idx }[]` ; `screen.mode` peut valoir `finals`.
  - `set_screen` redéfinie : modes `rotation`, `announcement`, `podium`, `finals` (contrainte `screen_mode` élargie).
  - `schedule_breaks.kind` accepte `'finals'` (contrainte remplacée) ; `BreakKind` TS, les zod de `planning/actions.ts` et `lib/results/schemas.ts`, et le bouton « Ajouter une phase finale » de `TimelineEditor` (60 min par défaut). Un bloc `finals` se lance comme un autre bloc (chrono du 4b), sans rencontre.
  - TS : `SlotRef.kind: "round" | "break" | "final"` ; `clockAt` inchangé (phase unique pour `final`) ; `publicLiveSchema` mis à jour.

- [ ] **Step 1: Tests** — DB : lancement de la période 1 de deux demi-finales (6 et 8 min) → `slot_seconds = 480`, `day_delays` inchangé, `launched_at` posé ; relancer une période déjà lancée → `LIVE_INVALID_SLOT` ; rencontre non prête → `LIVE_INVALID_SLOT` ; `set_screen(..., 'finals', null)` accepté ; `save_schedule` avec un bloc `finals` accepté ; anon refusé sur `live_launch_final`. Unit : `clockAt` d'un état `final` 480/480 → phase `play`, puis `over`.
- [ ] **Step 2:** `pnpm test:db && pnpm vitest run tests/unit/live-clock.test.ts` → FAIL.
- [ ] **Step 3:** Implémenter.
- [ ] **Step 4:** `pnpm supabase db reset && pnpm test:db && pnpm lint && pnpm typecheck && pnpm test:unit` → PASS.
- [ ] **Step 5:** Commit `feat: chrono des périodes, bloc « Phase finale », mode d'écran finals`.

### Task 4: Lecture navigateur, bonus au classement, gabarits dans « Format »

**Files:**
- Create: `src/lib/finals/schemas.ts`, `src/lib/finals/views.ts`, `src/components/finals/useFinals.ts`, `src/components/espace/FinalTemplatesFields.tsx`
- Modify: `src/lib/results/schemas.ts` (clé `bonus`), les appels à `computeStandings` (pages publiques, table, écran : passer `bonus`), `src/components/results/ScoreTable.tsx` (colonne « Bonus » si au moins un bonus), `src/app/espace/tournois/[id]/format/page.tsx` et `actions.ts`, `src/lib/tournaments/forms.ts`
- Test: `tests/unit/finals-views.test.ts`, `tests/unit/format-forms.test.ts` (ou le test existant des formulaires de format)

**Interfaces:**
- Consumes: `public_finals` (Task 2), `finalPlacements`/`finalStandings`/`matchScore` (Task 1), `useLiveFeed`/signal du 4b.
- Produces:
  - `publicFinalsSchema` (zod de la forme `public_finals`), `type PublicFinals`.
  - `useFinals(slug: string, opts?: { signalOf?: ... }): PublicFinals | null` — même mécanique que `useLiveResults` (signal + 10 s).
  - `bracketView(cat: PublicFinals["categories"][number]): { rounds: { round: number; label: string; matches: FinalMatchCard[] }[] }` avec `FinalMatchCard = { id; label; teamA: string | null; teamB: string | null; sourceLabelA: string; sourceLabelB: string /* « Vainqueur Demi-finale 1 », « 1er préliminaire » */; score: { a; b }; periods; winner; done; live: boolean }`.
  - `categoryFinalStandings(prelim: StandingRow[], cat: PublicFinals["categories"][number] | undefined): (StandingRow & { finalPlace: number; tied: boolean })[]` et `finalsState(cat): "none" | "in_progress" | "done"`.
  - Page « Format » : section « Composition des rencontres » (gabarits `main` et `final`, 1–6 périodes chacune : libellé, minutes, mode, atelier facultatif) ; formulaire refusé avec message si une catégorie est qualifiée (`CATEGORY_QUALIFIED`) — contrôle côté serveur par lecture de `final_brackets`.

- [ ] **Step 1: Tests** — `bracketView` : libellés de provenance, score cumulé, `live` vrai si une période a `launchedAt` et que la rencontre n'est pas terminée ; `categoryFinalStandings` en cours → préliminaire, terminé → places ; parsing du formulaire gabarits (6 périodes max, minutes 1..30, libellé requis).
- [ ] **Step 2:** `pnpm vitest run tests/unit/finals-views.test.ts tests/unit/format-forms.test.ts` → FAIL.
- [ ] **Step 3:** Implémenter ; ajouter toute nouvelle lecture avec embarquement à `tests/e2e/embeds.spec.ts`.
- [ ] **Step 4:** Mêmes tests → PASS ; `pnpm lint && pnpm typecheck && pnpm test:unit`.
- [ ] **Step 5:** Commit `feat: lecture de la phase finale, bonus au classement, gabarits`.

### Task 5: Table de marque — bloc « Phase finale »

**Files:**
- Create: `src/app/staff/table/finals-actions.ts`, `src/components/finals/FinalsPanel.tsx`, `src/components/finals/FinalMatchEntry.tsx`, `src/components/finals/PeriodsEditor.tsx`
- Modify: `src/app/staff/table/page.tsx`, `src/components/live/LivePanel.tsx` (lancement d'une série de périodes)
- Test: `tests/unit/finals-actions.test.ts`

**Interfaces:**
- Consumes: RPC des Tasks 2–3, `useFinals`, `bracketView`, `settledCategories`, `computeStandings`, `buildBracket`, `qualifiersFor`.
- Produces:
  - Actions serveur (retour `{ ok: true } | { ok: false; error: string }` comme `live-actions.ts`) : `qualifyCategory(tournamentId, categoryId, rankedTeamIds: string[])` (construit `buildBracket` côté serveur depuis `finals`, appelle `final_qualify`), `cancelQualification`, `setMatchPeriods`, `savePeriod`, `addExtraPeriod`, `finishMatch`, `forfeitFinal`, `launchFinalPeriods(tournamentId, dayIndex, slots: { matchId: string; idx: number }[])`.
  - `defaultFinalSeries(finals: PublicFinals): { matchId: string; idx: number }[]` (dans `src/lib/finals/views.ts`) — rencontres prêtes non terminées du tour le moins avancé de chaque catégorie, prochaine période non lancée ni saisie de chacune.
  - Panneau : par catégorie, état (non qualifiable avec ce qui manque / qualifiable / qualifiée / terminée) ; « Qualifier » envoie l'ordre du classement préliminaire calculé dans le navigateur (équipes forfait exclues) ; si une égalité touche la frontière ou les têtes de série sans tirage enregistré, bouton désactivé avec renvoi au tirage du 4a ; tableau ; saisie par période (score ou vainqueur), cumul et vainqueur provisoire ; « Terminer » avec la règle d'égalité (choix du vainqueur, tirs au but facultatifs, « Ajouter une prolongation ») ; forfait ; correction avec motif ; édition de composition avant lancement ; « Annuler la qualification » avec confirmation.
  - `LivePanel` : quand au moins une rencontre de phase finale est prête, propose « Lancer la période » sur `defaultFinalSeries` (cases à cocher), à côté du lancement de créneau existant ; libellé « Fin de la période » à l'échéance pour un créneau `final`.

- [ ] **Step 1: Tests** — `defaultFinalSeries` (deux catégories à des tours différents ; prolongation = période suivante ; rencontre terminée exclue) ; `qualifyCategory` refuse un ordre de longueur ≠ `qualifiersFor` avant l'appel RPC.
- [ ] **Step 2:** `pnpm vitest run tests/unit/finals-actions.test.ts` → FAIL.
- [ ] **Step 3:** Implémenter.
- [ ] **Step 4:** Tests → PASS ; `pnpm lint && pnpm typecheck && pnpm test:unit && pnpm build`.
- [ ] **Step 5:** Commit `feat: phase finale à la table de marque`.

### Task 6: Pages publiques — tableau et classement final

**Files:**
- Create: `src/app/t/[slug]/finale/page.tsx`, `src/components/finals/BracketView.tsx`
- Modify: `src/app/t/[slug]/classement/page.tsx` (et son composant client : classement final ou mention « Phase finale en cours » + lien), `src/app/t/[slug]/page.tsx` (lien « Phase finale » quand au moins une catégorie est qualifiée)
- Test: `tests/unit/finals-views.test.ts` (ajouts si logique ajoutée)

**Interfaces:**
- Consumes: `useFinals`, `bracketView`, `categoryFinalStandings`, `finalsState`.
- Produces: `/t/<slug>/finale` (onglets par catégorie comme le classement, rencontres par tour, score cumulé et détail des périodes, rencontre en cours mise en avant, 404 dans les mêmes cas que `/classement`) ; classement : colonne « Place » finale (« 3e ex æquo ») quand la phase finale de la catégorie est terminée.

- [ ] **Step 1:** Test unitaire de toute logique ajoutée (formatage « 3e ex æquo »).
- [ ] **Step 2:** FAIL. **Step 3:** Implémenter. **Step 4:** `pnpm lint && pnpm typecheck && pnpm test:unit && pnpm build` → PASS.
- [ ] **Step 5:** Commit `feat: pages publiques de la phase finale et classement final`.

### Task 7: Écran géant — mode « Phase finale » et podium final

**Files:**
- Create: `src/components/screen/ScreenFinals.tsx`
- Modify: `src/components/screen/PresenterScreen.tsx`, `src/lib/live/screen-views.ts`, `src/components/live/ScreenControls.tsx`, `src/components/live/LiveClock.tsx` ou `StationAlert.tsx` (libellé « Fin de la période » pour un créneau `final`)
- Test: `tests/unit/screen-views.test.ts` (ou le test existant des vues d'écran)

**Interfaces:**
- Consumes: `useFinals`, `bracketView`, `categoryFinalStandings`.
- Produces:
  - `finalsScreenView(finals: PublicFinals, live: PublicLive): { mode: "live"; matches: FinalMatchCard[] } | { mode: "bracket"; categoryId: string } | null` — rencontres de `state.finalSlots` si un créneau `final` est en cours/pausé, sinon le tableau de la première catégorie non terminée.
  - `podiumRows` alimenté par le classement final quand il existe (places ≤ 3, ex æquo compris), sinon le préliminaire.
  - Mode `finals` dans `ScreenControls`.

- [ ] **Step 1: Tests** — `finalsScreenView` (créneau final en cours → ses rencontres ; aucun → tableau) ; podium final avec deux 3e ex æquo.
- [ ] **Step 2:** FAIL. **Step 3:** Implémenter. **Step 4:** `pnpm lint && pnpm typecheck && pnpm test:unit && pnpm build` → PASS.
- [ ] **Step 5:** Commit `feat: écran géant de la phase finale et podium final`.

### Task 8: Parcours de bout en bout et documentation

**Files:**
- Create: `tests/e2e/finals.spec.ts`
- Modify: `docs/deploiement.md` (section Module 5), `tests/e2e/embeds.spec.ts`

- [ ] **Step 1:** `tests/e2e/finals.spec.ts` (gabarit de `tests/e2e/live.spec.ts`) : tournoi demi-finales + petite finale, rotation saisie → « Qualifier » → tableau visible sur `/t/<slug>/finale` ; lancer la période 1 des deux demi-finales, saisir, terminer (une égalité réglée par la table) ; finale et petite finale jouées → classement final sur `/t/<slug>/classement` (1er à 4e), podium final sur l'écran géant ; tentative de correction d'une rotation de la catégorie → message « Annulez d'abord la qualification de la catégorie ».
- [ ] **Step 2:** `docs/deploiement.md` : migration `20261223001200`, ordre (appliquer, vérifier droits : `public_finals` exécutable par anon, RPC d'écriture refusées à anon, tables finales illisibles par anon, contraintes élargies `schedule_breaks.kind`, `live_state.slot_kind`, `screen_mode`), puis fusion.
- [ ] **Step 3:** Build sans `.env.local` (pointé sur le projet hébergé), `pnpm test:e2e` complet → PASS.
- [ ] **Step 4:** Commit `test: parcours e2e de la phase finale, doc de déploiement`.

Hors plan (contrôleur) : application de la migration en production et fusion **sur demande explicite du porteur uniquement**.
