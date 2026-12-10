# Module 4a — Saisie des résultats, table de marque, classement en direct — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Le jour J, chaque résultat se saisit en quelques touches sur l'atelier ou à la table de marque, compte tout de suite et alimente un classement par catégorie suivi en direct par tout le monde.

**Architecture (approche A, décidée) :** le score saisi passe par une action serveur qui calcule les points avec le module pur `src/domain/scoring` et les enregistre par une RPC ; la base vérifie droits, délai, version, unicité des cartes. Le classement est calculé dans le navigateur par une fonction pure (`src/domain/ranking`) à partir de l'instantané publié et d'une RPC publique de résultats lue directement dans Supabase toutes les 10 s.

**Tech Stack:** Next.js 16 (lire `node_modules/next/dist/docs/` avant tout code Next), React 19, TypeScript, Tailwind 4, zod 4, Supabase (RLS, RPC), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-10-module-4a-saisie-classement-design.md` (tout, en particulier § 6 et § 6.12). Spécification générale § Module 4 et § 14 « Cartes coachs ».

## Global Constraints

- Cloudflare Workers gratuit : 10 ms de calcul par requête. Lectures publiques en direct **dans le navigateur, directement auprès de Supabase** (client anon), rafraîchies toutes les 10 s ; aucune page publique ne calcule le classement côté serveur.
- Migrations ≤ `20261209000950` en production : ne jamais les modifier. Nouvelle migration : `20261210001000_results.sql`.
- Conventions base : RLS partout, droits explicites (`revoke all` puis `grant`), fonctions `security definer set search_path = ''`, erreurs `P0001` message = code, traduites dans `src/lib/tournaments/errors.ts`, audit sans donnée personnelle.
- Logique métier pure dans `src/domain/` (aucun import React/Next/Supabase), tests exhaustifs.
- Aucune donnée de joueur·se dans les RPC/pages publiques ; motifs de correction et auteurs jamais publics.
- Les nouveaux champs de `tournaments.settings` ont un `.default()` zod (les tournois existants n'ont pas ces clés).
- Mobile d'abord, gros boutons, français, accessible.
- Saisie possible seulement si le tournoi est `in_progress` **et** le planning publié est à jour (`schedules.status = 'published'`) ; sinon code `RESULTS_CLOSED`.

## Review Focus

1. **Réseau instable** : la même saisie envoyée deux fois ne crée ni doublon ni correction parasite (même contenu → aucun changement de version).
2. **Saisie concurrente** : table et animateur·rice valident la même rencontre avec des contenus différents → la seconde, fondée sur une version dépassée, est refusée (`RESULT_VERSION_CONFLICT`) et l'écran montre le résultat actuel.
3. **Délai** : un `scorer` qui corrige après le début du tour suivant est refusé (`RESULT_DEADLINE_PASSED`) même en appelant la RPC directement ; la table passe avec un motif, refusée sans motif (`REASON_REQUIRED`).
4. **Carte coach rejouée** : une deuxième utilisation du même type par la même équipe est refusée (`COACH_CARD_USED`), y compris sur deux rencontres saisies presque en même temps.
5. **Classement à égalité totale** : équipes identiques sur tous les critères et pas de tirage enregistré → même rang affiché, ordre stable (numéro d'équipe), pas de crash.

---

## File Structure

- `src/domain/scoring/match-points.ts` — points d'une rencontre (tous barèmes, forfait, Double point).
- `src/domain/ranking/standings.ts` — classement d'une catégorie (repos, 11 Story, départage).
- `src/domain/ranking/deadlines.ts` — délais de correction et tour en cours depuis l'instantané.
- `src/domain/tournament/settings.ts` (modifié) — `forfeitScore`, `scoringBy`.
- `supabase/migrations/20261210001000_results.sql` — tables, RPC, redéfinition de `mark_forfeit`.
- `src/lib/results/{schemas.ts,load.ts}` — schémas zod des RPC de résultats, lecture.
- `src/app/staff/saisie/{page.tsx,actions.ts}`, `src/components/results/{MatchEntry.tsx,EntryForms.tsx}` — saisie mobile.
- `src/app/staff/table/page.tsx`, `src/components/results/{ScoreTable.tsx,CorrectionDialog.tsx,StoryPanel.tsx,TieDraw.tsx}` — table de marque.
- `src/app/t/[slug]/classement/page.tsx`, `src/components/results/{LiveStandings.tsx,useLiveResults.ts,RecentResults.tsx}` — public.

---

### Task 1: Points d'une rencontre (domaine pur) et réglages

**Files:**
- Create: `src/domain/scoring/match-points.ts`
- Modify: `src/domain/tournament/settings.ts` (+ `forfeitScore`, `scoringBy`), `src/app/espace/tournois/[id]/format/{page.tsx,actions.ts}` (deux champs)
- Test: `tests/unit/match-points.test.ts`, `tests/unit/settings.test.ts` (ajouts)

**Interfaces:**
- Produces:
  - `type TeamEntry = { teamId: string; score?: number; success?: boolean; place?: number; winner?: boolean; forfeit?: boolean; card?: CoachCard | null }`, `type CoachCard = "cheh" | "coach_duel" | "double_point"`.
  - `type TeamPoints = { teamId: string; points: number; outcome: "win" | "draw" | "loss" | "none"; goalsFor: number | null; goalsAgainst: number | null; forfeit: boolean }`.
  - `computeMatchPoints(rule: ScoringRule, entries: TeamEntry[], opts: { forfeitPoints: number; forfeitScore: number }): TeamPoints[]` — même ordre que `entries`.
  - `validateEntries(rule, entries): string | null` — code d'erreur (`RESULT_INCOMPLETE`, `RESULT_INVALID`) ou null.
  - Settings : `forfeitScore: number` (0..50, défaut 3), `scoringBy: "table" | "scorers"` (défaut `"scorers"` = animateur·rices + table).
- Règles (spec § 6.2, 6.7, 6.8, 6.12.1-3) : `versus` 2 équipes, victoire = score > adverse, égalité → `draw` (ou `win` pour les deux si `tieCountsAsWin`) ; `winners` : cochés → `win`/points `winner`, autres → `none`/`other` ; `ranking` : place 1 → `win`, points `places[place-1]` ou `others`, ex æquo = même place ; `cooperation`/`contract` : `win`/`loss`. Forfait : l'équipe forfait → `forfeitPoints`, `outcome "loss"` ; en `versus` à deux, l'adversaire présent → victoire, score `forfeitScore`–0 (goalsFor/Against renseignés) sans saisie ; double forfait → les deux `forfeitPoints`, scores null. Double point : points ×2 si `outcome === "win"`. `cheh` et `coach_duel` : aucun effet de calcul.

- [ ] **Step 1: Tests** (`match-points.test.ts`), barèmes par défaut `UFOSTREET_DEFAULT_RULES` : versus 7–5 → [4 win, 2 loss], goalsFor/Against 7/5 et 5/7 ; versus 5–5 → [2 draw, 2 draw] ; versus 5–5 avec `tieCountsAsWin` → deux `win` à 4 ; forfait de B en versus → A `{points:4, outcome:"win", goalsFor:3, goalsAgainst:0}`, B `{points:0 (forfeitPoints), outcome:"loss", forfeit:true}` ; double forfait → deux × `forfeitPoints`, goals null ; Double point sur le gagnant 7–5 → 8, sur le perdant → 2 ; cooperation [réussi, échoué] → [4, 2] ; contract rempli → 6 ; ranking 3 équipes places [1,2,3] → [6,4,3] et place 4 → `others` 2 ; ranking ex æquo [1,1,3] → [6,6,3] ; winners cochés [A] sur trio → A 3 win, B/C 0 none ; trio ranking avec C forfait → A/B classés entre eux, C forfeitPoints ; `validateEntries` : versus sans score → `RESULT_INCOMPLETE`, score négatif → `RESULT_INVALID`, versus à 3 équipes → `RESULT_INVALID`, place 0 → `RESULT_INVALID`. Settings : un objet sans `forfeitScore`/`scoringBy` se parse avec 3 et `"scorers"` ; `forfeitScore: 51` refusé.
- [ ] **Step 2:** `pnpm vitest run tests/unit/match-points.test.ts tests/unit/settings.test.ts` → FAIL.
- [ ] **Step 3:** implémenter ; onglet Format : « Score d'un forfait (duel) » et « Qui saisit les résultats » (« Animateur·rices et table de marque » / « Table de marque seule »).
- [ ] **Step 4:** tests → PASS ; `pnpm lint && pnpm typecheck && pnpm test:unit`.
- [ ] **Step 5:** Commit `feat: points d'une rencontre (barèmes, forfait, cartes) et réglages de saisie`.

### Task 2: Classement et délais (domaine pur)

**Files:**
- Create: `src/domain/ranking/standings.ts`, `src/domain/ranking/deadlines.ts`
- Test: `tests/unit/standings.test.ts`, `tests/unit/deadlines.test.ts`

**Interfaces:**
- Consumes: `PublishedSnapshot` (`src/domain/schedule/snapshot.ts` : `timeline`, `matches`, `teams`, `days`, `workshops`), `TeamPoints` (Task 1), `TIE_BREAKERS`.
- Produces:
  - `type ResultRow = { phase: "rotation" | "rupture"; round: number | null; breakIndex: number | null; workshopId: string; categoryId: string; teams: TeamPoints[] }`.
  - `type StandingInput = { snapshot: PublishedSnapshot; results: ResultRow[]; story: { teamId: string; points: number }[]; teamStatus: Record<string, "confirmed" | "present" | "forfeit">; forfeitSince: Record<string, string /* ISO */>; draws: Record<string /*categoryId*/, string[] /*teamIds dans l'ordre*/>; classicWorkshopIds: string[]; tieBreakers: TieBreaker[]; restPoints: number; now: Date }` — `restPoints` = `REST_POINTS` exporté par `standings.ts`, égal à `UFOSTREET_DEFAULT_RULES.versus.win` (4).
  - `forfeitSince` vient de `teams.forfeit_at`.
  - (fin du type)`.
  - `type StandingRow = { rank: number; teamId: string; number: number | null; name: string; points: number; played: number; wins: number; draws: number; losses: number; goalDiff: number; goalsFor: number; forfeit: boolean }`.
  - `computeStandings(input: StandingInput): Record<string /*categoryId*/, StandingRow[]>`.
  - `restSlots(snapshot): { teamId: string; round: number; dayIndex: number; end: string }[]` — équipes de la catégorie, catégorie jouant ce jour-là et ayant ≥ 1 rencontre au tour, équipe sans rencontre au tour (spec § 6.12.5).
  - `editDeadline(snapshot, match: { phase; round: number | null; breakIndex: number | null; dayIndex: number }): string` (ISO) et `currentRound(snapshot, now: Date): { dayIndex: number; round: number } | null` (spec § 6.12.6 : rotation → début du tour suivant du même jour ; dernier tour du jour → fin + 15 min ; rupture → fin du bloc + 15 min).
- Départage : `points`, `goal_difference`, `goals_for` (duels seulement), `wins`, `head_to_head` (mini-classement des rencontres entre équipes à égalité, ignoré si toutes ne se sont pas rencontrées), `classic_points` (rotation, `classicWorkshopIds`), `draw` (ordre `draws[categoryId]` ; équipes absentes du tirage restent à égalité). Égalité persistante → même rang, ordre par numéro d'équipe. Repos : `restPoints` par créneau de `restSlots` dont `end ≤ now`, sauf après `forfeitSince[teamId]`. 11 Story : ajouté aux points, pas à `played`/V/N/D.

- [ ] **Step 1: Tests** : fixture 4 équipes / 2 ateliers + une équipe au repos (mode bye, 5 équipes) construite avec `buildSnapshot` ; repos compté seulement quand `end ≤ now` et valant `restPoints` (4) ; équipe forfait à 10:00 : repos d'avant gardé, après non ; égalité de points départagée par différence puis marqués ; `head_to_head` à 3 équipes qui se sont toutes rencontrées vs pas toutes (ignoré) ; `classic_points` ; égalité totale sans tirage → même rang, ordre par numéro ; tirage enregistré → rangs distincts ; 11 Story +6 sans changer `played` ; équipe forfait présente avec `forfeit: true`. `editDeadline` : tour 2 → début du tour 3 ; dernier tour du jour 1 → fin + 15 min ; rupture → fin du bloc + 15 min. `currentRound` : avant le premier tour → premier tour ; pendant une pause → tour suivant ; après la fin → null.
- [ ] **Step 2:** FAIL. **Step 3:** implémenter. **Step 4:** PASS + `pnpm typecheck`.
- [ ] **Step 5:** Commit `feat: classement en direct et délais de correction (domaine)`.

### Task 3: Base — résultats, corrections, cartes, 11 Story, forfaits

**Files:**
- Create: `supabase/migrations/20261210001000_results.sql`
- Modify: `src/lib/tournaments/errors.ts`
- Test: `tests/db/results.test.ts`, `tests/db/grants.test.ts` (ajouts)

**Interfaces:**
- Produces (noms exacts) :
  - Tables : `match_results (match_id pk → matches, version int, entered_by uuid, entered_at, updated_at)`, `match_result_teams (match_id, team_id, score int null, success bool null, place int null, winner bool null, forfeit bool, card text null check in ('cheh','coach_duel','double_point'), coach_duel_won bool null, points int ≥ 0, outcome text check in ('win','draw','loss','none'), goals_for int null, goals_against int null, pk (match_id, team_id))`, `result_corrections (id, match_id, author uuid, at, before jsonb, after jsonb, reason text)`, `story_results (tournament_id, team_id, fulfilled bool, points int, entered_at, pk (tournament_id, team_id))`, `tie_draws (tournament_id, category_id, team_ids uuid[], pk (tournament_id, category_id))`. Index unique partiel : `unique (team_id, card) where card is not null` sur `match_result_teams` (une équipe appartient à un seul tournoi).
  - `matches.status` : check élargi à `('planned','played','forfeit')` (alter du check existant, migration nouvelle).
  - `save_match_result(p_match_id uuid, p_expected_version int, p_teams jsonb, p_reason text) returns int` (nouvelle version) : droits (`scorer` si l'atelier est dans `workshop_ids` et `settings.scoringBy = 'scorers'` ; `scorekeeper`, `full`, chargé, architecte toujours), `RESULTS_CLOSED`, `RESULT_VERSION_CONFLICT` (version ≠ attendue ; 0 = première saisie), délai : `scorer` après `_result_deadline(p_match_id)` → `RESULT_DEADLINE_PASSED`, table/chargé après délai sans motif → `REASON_REQUIRED` ; équipes exactement celles de `match_teams` ; `COACH_CARD_USED` ; même contenu que l'existant → renvoie la version actuelle sans écrire ; sinon écrit, trace la correction si résultat existant, passe `result_locked = true`, `status` played/forfeit, audit `result.saved` (ids).
  - `_result_deadline(p_match_id) returns timestamptz` : même règle que `editDeadline` (Task 2) lue dans `schedules.published_snapshot->'timeline'`.
  - `create_free_match(p_tournament_id, p_break_id, p_workshop_id, p_team_ids uuid[]) returns uuid` (table/chargé ; rupture `free` seulement).
  - `save_story_result(p_tournament_id, p_team_id, p_fulfilled bool, p_points int)` (table/chargé).
  - `set_tie_draw(p_tournament_id, p_category_id, p_team_ids uuid[])` (table/chargé).
  - `match_forfeits (match_id, team_id, pk)` : forfait déclaré d'une équipe sur une rencontre pas encore saisie ; `teams.forfeit_at timestamptz null` (renseigné au passage en `forfeit`).
  - `declare_day_forfeit(p_team_id) returns uuid[]` (table/chargé) et `mark_forfeit` redéfinie (accueil, même effet, sans retour utilisé) : statut `forfeit`, `forfeit_at = now()`, insère `match_forfeits` pour les rencontres de l'équipe sans résultat dont l'heure de début (instantané) n'est pas passée ; renvoie leurs ids. Les rencontres déjà saisies ou commencées ne sont pas touchées.
  - `public_results(p_slug text) returns jsonb` (anon) : `{ results: [{ matchId, phase, round, breakIndex, workshopId, categoryId, updatedAt, teams: [{ teamId, score, points, outcome, goalsFor, goalsAgainst, forfeit, card }] }], story: [{teamId, points}], teamStatus: {teamId: status}, forfeitSince: {teamId: iso}, draws: {categoryId: [teamIds]}, forfeits: [{matchId, teamId}], classicWorkshopIds: [...] (ateliers dont l'activité est de la famille classique), tieBreakers: [...] }` ; null si brouillon ou planning non publié. Ni auteur, ni motif, ni `coach_duel_won` inutile.
  - `staff_results(p_tournament_id uuid) returns jsonb` : idem + `version` par rencontre, auteurs (display_name), corrections (avec motif), cartes restantes ; staff du tournoi seulement.
- Codes à traduire : `RESULTS_CLOSED`, `RESULT_VERSION_CONFLICT`, `RESULT_DEADLINE_PASSED`, `REASON_REQUIRED`, `COACH_CARD_USED`, `RESULT_TEAMS_MISMATCH`, `FREE_MATCH_INVALID`.

- [ ] **Step 1: Tests db** : scorer de l'atelier enregistre (version 1, `result_locked` vrai) ; scorer d'un autre atelier → `FORBIDDEN` ; `scoringBy = 'table'` → scorer `FORBIDDEN` ; même contenu renvoyé → version inchangée, aucune ligne dans `result_corrections` ; contenu différent avec version 1 → version 2 + une correction ; version attendue 1 alors qu'elle vaut 2 → `RESULT_VERSION_CONFLICT` ; délai passé (instantané avec horaires dans le passé) : scorer → `RESULT_DEADLINE_PASSED`, table sans motif → `REASON_REQUIRED`, avec motif → OK ; tournoi non `in_progress` → `RESULTS_CLOSED` ; planning modifié non republié → `RESULTS_CLOSED` ; Double point deux fois même équipe (deux rencontres) → `COACH_CARD_USED` ; `save_schedule` refusé après une saisie (existant) ; `declare_day_forfeit` : rencontres futures non saisies marquées, rencontres passées non touchées ; `mark_forfeit` (accueil) même effet ; `public_results` : brouillon → null, clés exactes (aucun `reason`, `author`, `entered_by`), anon OK ; `staff_results` : réception OK lecture, anon refusé. Grants : anon exécute `public_results` seulement.
- [ ] **Step 2:** FAIL. **Step 3:** écrire la migration (+ errors.ts). **Step 4:** `pnpm supabase db reset && pnpm -s tsx scripts/e2e-setup.ts && pnpm test:db` → PASS.
- [ ] **Step 5:** Commit `feat(db): résultats, corrections, cartes coachs, 11 Story, forfaits`.

### Task 4: Saisie mobile (animateur·rice et table)

**Files:**
- Create: `src/lib/results/schemas.ts`, `src/lib/results/load.ts`, `src/app/staff/saisie/page.tsx`, `src/app/staff/saisie/actions.ts`, `src/components/results/MatchEntry.tsx`, `src/components/results/EntryForms.tsx`
- Modify: `src/app/staff/page.tsx` (lien « Saisir les résultats » selon le rôle), `src/app/espace/tournois/[id]/planning` (bouton « Démarrer le tournoi » → `in_progress`, si publié)
- Test: `tests/unit/results-actions.test.ts`

**Interfaces:**
- Consumes: Task 1 (`computeMatchPoints`, `validateEntries`), Task 2 (`editDeadline`, `currentRound`), Task 3 RPC.
- Produces:
  - `saveMatchResult(input: { tournamentId: string; matchId: string; expectedVersion: number; entries: TeamEntry[]; reason?: string }): Promise<{ ok: true; version: number } | { ok: false; code: string; message: string; current?: unknown }>` — lit la règle de l'atelier et les réglages, `validateEntries`, `computeMatchPoints`, appelle `save_match_result` ; en conflit, renvoie le résultat actuel.
  - `declareDayForfeit(tournamentId, teamId)` : appelle `declare_day_forfeit`, puis pour chaque duel `versus` à deux équipes renvoyé, enregistre le résultat complet (forfait + adversaire vainqueur `forfeitScore`–0) via `saveMatchResult` ; les autres rencontres gardent le forfait pré-coché (`match_forfeits`) pour la saisie normale des équipes présentes. L'accueil (`mark_forfeit`) passe par la même action serveur.
  - Écran : ateliers du staff, rencontre de `currentRound` en tête, tours précédents repliés ; formulaire selon le barème (§ 6.2 de la spec, croquis inclus) ; points affichés avant « Valider » ; « Forfait… », « Carte coach… » (cartes restantes seulement ; pour `coach_duel`, case « duel gagné »), état « Enregistré ✓ / modifiable jusqu'à HH:MM » ; message d'erreur traduit ; en conflit, affiche le résultat actuel avec « Reprendre ».
- [ ] **Step 1: Tests** (`results-actions.test.ts`, client Supabase simulé) : versus 7–5 → RPC appelée avec points [4,2] et outcomes ; conflit RPC → `{ok:false, code:"RESULT_VERSION_CONFLICT", current}` ; entrées incomplètes → pas d'appel RPC, `RESULT_INCOMPLETE` ; `declareDayForfeit` → une sauvegarde par duel futur avec l'adversaire à `forfeitScore`–0.
- [ ] **Step 2:** FAIL. **Step 3:** implémenter (lire les guides Next sur Server Actions).
- [ ] **Step 4:** `pnpm lint && pnpm typecheck && pnpm test:unit && pnpm build` ; captures Pixel 7 : duel, ranking (passages), forfait.
- [ ] **Step 5:** Commit `feat: saisie mobile des résultats`.

### Task 5: Table de marque

**Files:**
- Create: `src/app/staff/table/page.tsx`, `src/components/results/{ScoreTable.tsx,CorrectionDialog.tsx,StoryPanel.tsx,TieDraw.tsx}`
- Modify: `src/app/staff/page.tsx` (lien pour `scorekeeper`/`full`), onglet Planning du chargé (lien vers la table)
- Test: `tests/unit/score-table.test.ts`

**Interfaces:**
- Consumes: `staff_results`, `saveMatchResult`, `declareDayForfeit`, `computeStandings`, `create_free_match`, `save_story_result`, `set_tie_draw`.
- Produces: grille ateliers × tours par jour avec états `missing | saved | forfeit | corrected` ; filtre catégorie ; clic → `MatchEntry` en mode table (motif exigé après délai) ; historique des corrections ; panneau forfait de journée ; panneau 11 Story (case par équipe, points `contract`) ; cartes restantes par équipe ; égalités non départagées → `TieDraw` (ordre glissé, enregistré) ; ruptures `free` : « Ajouter un résultat » (choix des équipes → `create_free_match` puis saisie) ; rafraîchissement 10 s.
  - Fonction pure testable : `tableCells(snapshot, results, now): { dayIndex; round | breakIndex; workshopId; state }[]`.
- [ ] **Step 1: Tests** `tableCells` : rencontre sans résultat passée → `missing` ; avec correction → `corrected` ; forfait → `forfeit`.
- [ ] **Step 2-4:** FAIL → implémenter → `pnpm lint && pnpm typecheck && pnpm test:unit && pnpm build` ; capture ordinateur.
- [ ] **Step 5:** Commit `feat: table de marque (suivi, corrections, forfaits, 11 Story, tirage)`.

### Task 6: Classement public en direct

**Files:**
- Create: `src/app/t/[slug]/classement/page.tsx`, `src/components/results/{LiveStandings.tsx,useLiveResults.ts,RecentResults.tsx}`
- Modify: `src/app/t/[slug]/page.tsx` (lien « Classement »), pages équipe/atelier (derniers résultats via `RecentResults`), `src/app/t/[slug]/planning` (scores dans la grille, facultatif)
- Test: `tests/unit/live-results.test.ts`

**Interfaces:**
- Consumes: `public_results`, `computeStandings`, `loadPublicSchedule` (`src/lib/schedule/public-load.ts`).
- Produces: `useLiveResults(slug, intervalMs = 10000)` — client anon Supabase dans le navigateur, `public_results`, parse zod (`src/lib/results/schemas.ts`), garde la dernière bonne réponse en cas d'erreur réseau, pause quand l'onglet est caché ; `LiveStandings` : onglets par catégorie, tableau rang / équipe / pts / J / V-N-D / diff, mention « forfait », « Mis à jour à HH:MM:SS » ; page serveur : rendu de l'instantané seul (pas de calcul de classement serveur).
- [ ] **Step 1: Tests** (hook avec timers simulés) : premier chargement, puis rafraîchissement après 10 s ; erreur réseau → données précédentes gardées + indicateur ; réponse invalide → ignorée.
- [ ] **Step 2-4:** FAIL → implémenter → vérifications + captures Pixel 7 du classement.
- [ ] **Step 5:** Commit `feat: classement public en direct`.

### Task 7: Parcours bout en bout, documentation, production

**Files:**
- Create: `tests/e2e/results.spec.ts`
- Modify: `docs/deploiement.md`

- [ ] **Step 1: E2E** : chargé publie un planning (16 équipes, 2 catégories) puis « Démarrer le tournoi » ; animateur·rice (lien staff `scorer` sur un atelier) saisit un duel 7–5 → classement public mis à jour en ≤ 12 s ; corrige avant délai ; table : saisit un autre atelier, joue Double point, déclare un forfait de journée, coche 11 Story, corrige après délai (motif exigé) ; deux onglets saisissent la même rencontre → le second reçoit le conflit ; aucune chaîne de nom de joueur·se ni motif dans le HTML/JSON public.
- [ ] **Step 2:** suite e2e complète → PASS.
- [ ] **Step 3:** `docs/deploiement.md` : migration `20261210001000` (ordre : migration, vérifications SQL — anon exécute `public_results` mais pas `save_match_result` —, fusion).
- [ ] **Step 4:** Commit `test(e2e)+docs: module 4a`.
- [ ] **Step 5 (contrôleur) :** appliquer la migration en production, vérifier, PR puis fusion sur demande du porteur.

## Hors de ce plan
Écran présentateur, chronomètre, retard, atelier fermé (4b) ; phase finale (module 5) ; statistiques (module 6).
