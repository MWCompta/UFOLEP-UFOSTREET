# Module 6a — Clôture du tournoi Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Quand un tournoi est terminé : page de résultats publique permanente, onglet « Résultats » (exports Excel, palmarès PDF, qualification nationale, correction avec motif), bouton « Terminer le tournoi / voir les résultats » avec avertissement, gel du classement en base.

**Architecture:** Les résultats sont calculés à partir des scores enregistrés (mêmes lectures que le classement public : `public_results`, `public_finals`, instantané publié) par un module pur `src/lib/closure/` partagé par la page publique, l'avertissement, les exports et le palmarès. La base ne stocke que les décisions de qualification nationale ; elle gèle ce qui change le classement une fois le tournoi « Terminé » et n'ouvre la correction qu'à travers des fonctions dédiées (motif obligatoire, chargé ou architecte). Exports et PDF sont fabriqués dans le navigateur (`exceljs`, `pdfmake`, déjà présents).

**Tech Stack:** Next.js 16 (lire `node_modules/next/dist/docs/` avant d'écrire du code Next, cf. AGENTS.md), React 19, TypeScript, Tailwind 4, zod 4, Supabase Postgres (RLS, RPC), Vitest, Playwright, pnpm.

**Spec:** `docs/superpowers/specs/2026-12-23-module-6a-cloture-design.md`

## Global Constraints

- Migration nouvelle unique : `supabase/migrations/20261226001600_closure.sql`. Les migrations ≤ 20261225001500 sont en production : jamais modifiées ; une fonction existante n'est redéfinie que par `create or replace` à signature identique, en partant de sa **dernière** définition, droits conservés.
- Conventions base : RLS partout ; `revoke all … from public, anon, authenticated, service_role` puis `grant` explicite ; fonctions `security definer set search_path = ''` ; codes `raise exception '<CODE>' using errcode = 'P0001'` traduits dans `src/lib/tournaments/errors.ts` ; journal d'audit (`audit_log`) par identifiants seulement.
- Statuts concernés : « Terminé » = `finished`, « Archivé » = `archived`. Statuts d'équipe ayant pris part : `confirmed`, `present`, `forfeit`.
- Droits : onglet, exports, qualification et correction après clôture réservés à `can_manage_tournament` (chargé du tournoi ou architecte). Aucune donnée personnelle sur une page publique ; les qualifiées n'y figurent que par le nom d'équipe.
- Textes exacts :
  - bouton : « Terminer le tournoi / voir les résultats » ;
  - mention de catégorie / groupe incomplet : « Résultats incomplets » ;
  - avertissement avant l'export Participants : « Ce fichier contient des données personnelles de mineur·es : ne le transmettez qu'aux personnes qui en ont besoin. » ;
  - écart de qualification : « La proposition a changé depuis la confirmation » ;
  - erreurs : `TOURNAMENT_FINISHED` « Le tournoi est terminé : le classement ne peut plus changer (seule la correction d'un score avec motif reste possible, onglet Résultats). » ; `CORRECTION_NOT_FINISHED` « La correction avec motif ne concerne qu'un tournoi terminé. » ; `CORRECTION_REASON_REQUIRED` « Indiquez le motif de la correction. » ; `CORRECTION_CARDS_LOCKED` « Les cartes coachs ne se corrigent pas après la fin du tournoi. » ; `QUALIFICATION_REASON_REQUIRED` « Indiquez le motif : l'équipe désignée n'est pas celle proposée. » ; `QUALIFICATION_INVALID_TEAM` « Cette équipe n'appartient pas à la catégorie ou n'a pas pris part au tournoi. » ; `QUALIFICATION_CLOSED` « La qualification nationale se décide sur un tournoi terminé, non archivé. ».
- Groupes de rencontre : un groupe fusionné « Jusqu'à la fin » a un seul podium ; la qualification nationale est **par catégorie** (mieux classée de la catégorie dans le classement du groupe).
- Un tournoi non terminé s'affiche et se comporte exactement comme aujourd'hui.
- Mobile d'abord : aucune page ne défile horizontalement à 390 px (mesure `scrollWidth <= document.documentElement.clientWidth`).
- Exports : colonnes de l'export des qualifiées, dans cet ordre : Catégorie, Équipe, Nom, Prénom, Date de naissance, N°, Voie, Code postal, Commune, Licence / UFOPASS (type : « Licence », « UFOPASS » ou vide), N° de licence / UFOPASS (vide s'il n'existe pas).

## Review Focus

- Tournoi terminé sans aucun résultat (test en un clic) : la page publique, les exports et le palmarès s'affichent sans erreur, toutes les unités « Résultats incomplets », aucune qualifiée proposée.
- Égalité à la 1re place d'une catégorie (classement préliminaire sans phase finale) : aucune équipe proposée d'office, l'onglet signale l'égalité, le chargé désigne avec motif.
- Correction après clôture d'une rencontre préliminaire d'une catégorie qualifiée en phase finale : refusée avec le même code qu'en cours de tournoi (`CATEGORY_QUALIFIED`).
- Tournoi archivé : page publique toujours en ligne, onglet en lecture seule, toute écriture (correction, qualification) refusée.
- Noms d'équipes ou de joueur·ses avec accents, apostrophes, `=`/`+` en tête : exports Excel lisibles, aucune formule interprétée (cellule texte).

---

### Task 1: Base — gel du classement, correction avec motif, qualification nationale

**Files:**
- Create: `supabase/migrations/20261226001600_closure.sql`
- Modify: `src/lib/tournaments/errors.ts`
- Test: `tests/db/closure.test.ts`, `tests/unit/tournament-errors.test.ts`

**Interfaces:**
- Produces (SQL) :
  - table `public.national_qualifications (tournament_id uuid, category_id uuid primary key references tournament_categories on delete cascade, team_id uuid not null references teams on delete cascade, designated boolean not null, reason text check (char_length(reason) <= 500), decided_by uuid, decided_at timestamptz default now())`, RLS : select si `can_manage_tournament(tournament_id)`, aucune écriture directe.
  - `confirm_national_qualification(p_tournament_id uuid, p_category_id uuid, p_team_id uuid, p_designated boolean, p_reason text default null) returns void` (upsert) ; `cancel_national_qualification(p_tournament_id uuid, p_category_id uuid) returns void` — `authenticated`.
  - `public_national_qualifications(p_slug text) returns jsonb` — `[{ categoryId, teamId, teamName }]`, vide si le tournoi n'est ni `finished` ni `archived` — `anon, authenticated`.
  - `correct_closed_match_result(p_match_id uuid, p_expected_version int, p_teams jsonb, p_reason text) returns int` ; `correct_closed_final_period(p_match_id uuid, p_idx int, p_score_a int, p_score_b int, p_winner_side text, p_reason text) returns void` ; `correct_closed_final_forfeit(p_match_id uuid, p_team_id uuid, p_reason text) returns void` — `authenticated`.

- [ ] **Step 1: Write the failing db tests** in `tests/db/closure.test.ts` (même harnais que `tests/db/finals-units.test.ts`) :
  - tournoi `finished` : `update teams set bonus_points`, `status`, `category_id`, et `delete from teams` par le chargé → `TOURNAMENT_FINISHED` ; `update players set city` → accepté ; `set_tie_draw` → accepté ; `save_story_result` → `RESULTS_CLOSED` (inchangé) ; `save_match_result` direct → `RESULTS_CLOSED` (inchangé).
  - tournoi `in_progress` : les mêmes mises à jour d'équipe → acceptées (aucun changement).
  - `correct_closed_match_result` : motif vide ou `null` → `CORRECTION_REASON_REQUIRED` ; tournoi `in_progress` ou `archived` → `CORRECTION_NOT_FINISHED` ; membre staff non chargé (table de marque) → `FORBIDDEN` ; chargé, motif « Erreur de saisie » → score enregistré, ligne dans `result_corrections` avec ce motif ; passage d'un résultat à forfait → accepté ; carte coach différente de celle enregistrée → `CORRECTION_CARDS_LOCKED` ; rencontre préliminaire d'une catégorie qualifiée → `CATEGORY_QUALIFIED`.
  - `correct_closed_final_period` / `correct_closed_final_forfeit` : chargé + motif sur un tournoi `finished` → accepté ; sans motif → `CORRECTION_REASON_REQUIRED`.
  - après l'appel d'un `correct_closed_*`, dans une **nouvelle** transaction, `save_match_result` direct reste `RESULTS_CLOSED` (le droit d'écriture ne fuit pas).
  - qualification : équipe d'une autre catégorie ou `rejected` → `QUALIFICATION_INVALID_TEAM` ; `p_designated = true` sans motif → `QUALIFICATION_REASON_REQUIRED` ; tournoi `in_progress` ou `archived` → `QUALIFICATION_CLOSED` ; confirmation puis seconde confirmation → une seule ligne (remplacée) ; `cancel` → ligne supprimée ; audit avec identifiants seulement ; `anon` ne lit pas `national_qualifications` ; `public_national_qualifications` renvoie `[]` pour `in_progress` et le nom d'équipe pour `finished`.

- [ ] **Step 2: Run** `pnpm test:db -- closure` — Expected: FAIL (fonctions et table absentes).

- [ ] **Step 3: Implement the migration.**
  - Gel : déclencheur `before update or delete on public.teams` (`_closed_lock_team`) levant `TOURNAMENT_FINISHED` quand le tournoi est `finished` ou `archived` et que `bonus_points`, `status` ou `category_id` change (ou suppression). Même modèle que `_finals_lock_team_row` (`20261223001200_finals.sql:249`). 11 Story et cartes coachs sont déjà fermés par `_results_open`.
  - Correction : redéfinir `_results_open(uuid)` (dernière définition `20261210001000_results.sql:370`) pour renvoyer aussi vrai quand le tournoi est `finished` **et** `current_setting('ufostreet.closed_correction', true) = 'on'`. Chaque `correct_closed_*` : `can_manage_tournament` sinon `FORBIDDEN` ; statut `finished` sinon `CORRECTION_NOT_FINISHED` ; motif `btrim` non vide sinon `CORRECTION_REASON_REQUIRED` ; `perform set_config('ufostreet.closed_correction', 'on', true)` ; appel de `save_match_result` / `final_save_period` / `final_forfeit` avec le motif ; `set_config(..., 'off', true)` avant de rendre la main. `correct_closed_match_result` compare d'abord les cartes de `p_teams` à celles enregistrées pour la rencontre (`CORRECTION_CARDS_LOCKED` si une diffère).
  - Qualification : contrôles dans l'ordre `FORBIDDEN`, `QUALIFICATION_CLOSED`, `QUALIFICATION_INVALID_TEAM` (équipe du tournoi, de cette catégorie, statut `confirmed`/`present`/`forfeit`), `QUALIFICATION_REASON_REQUIRED` ; `decided_by = auth.uid()` ; audit `national_qualification_confirmed` / `_cancelled`.
  - Ajouter les textes de Global Constraints dans `errors.ts` et leurs assertions dans `tournament-errors.test.ts`.

- [ ] **Step 4: Run** `pnpm supabase db reset`, re-seed (`pnpm -s tsx scripts/e2e-setup.ts` avec les variables du Supabase local), `pnpm test:db`, `pnpm test:unit`, `pnpm typecheck`, `pnpm lint` — Expected: PASS.

- [ ] **Step 5: Commit** `feat: clôture du tournoi en base (gel, correction avec motif, qualification nationale)`.

### Task 2: Domaine — résultats de clôture, complétude, propositions de qualification

**Files:**
- Create: `src/lib/closure/results.ts`, `src/lib/closure/load.ts`
- Test: `tests/unit/closure-results.test.ts`

**Interfaces:**
- Consumes : `groupStandingsView`, `standingsGroups`, `snapshotPlayGroups` (`src/lib/results/standings-tables.ts`), `qualificationUnits`, `finalsState`, `categoryFinalStandings` (`src/lib/finals/views.ts`), `podiumRows` (`src/lib/live/screen-views.ts`), `computeStandings`, `filterByCategory` (`src/domain/ranking/standings.ts`).
- Produces :
  - `type UnitGaps = { missingMatches: number; finals: "none" | "not_qualified" | "in_progress" | "done" }`
  - `type ClosureUnit = { id: string; label: string; categoryIds: string[]; complete: boolean; gaps: UnitGaps; podium: PodiumRow[]; finalRows: (StandingRow & { finalPlace?: number; tied?: boolean })[] }`
  - `type NationalProposal = { categoryId: string; teamId: string | null; why: "incomplete" | "tie" | null }`
  - `buildClosure(input: { snapshot: PublishedSnapshot; results: PublicResults; finals: PublicFinals | null; tieBreakers: TieBreaker[]; finalsFormat: string }): { units: ClosureUnit[]; proposals: NationalProposal[]; matches: ClosureMatch[] }` — `ClosureMatch = { phase: "preliminary" | "final"; round: number | null; workshop: string | null; teams: { name: string; score: number | null; forfeit: boolean }[] }`.
  - `loadClosure(slug: string)` (serveur, lectures publiques) → `{ tournament, closure }`.

- [ ] **Step 1: Write failing tests** `tests/unit/closure-results.test.ts` :
  - aucun résultat : toutes les unités `complete: false`, `gaps.missingMatches` = nombre de rencontres de l'instantané, propositions `{ teamId: null, why: "incomplete" }`.
  - tout joué, sans phase finale (`finalsFormat` « aucune ») : `complete: true`, `finals: "none"`, podium = 3 premiers préliminaires, proposition = 1re équipe.
  - égalité à la 1re place sans phase finale : `teamId: null, why: "tie"`.
  - phase finale qualifiée non terminée : `finals: "in_progress"`, `complete: false`.
  - groupe fusionné « Jusqu'à la fin » (Mixte + Féminine) terminé : une seule unité (label « Mixte + Féminine »), un podium, **deux** propositions (meilleure Mixte, meilleure Féminine du classement du groupe).
  - groupe « Première phase seulement » : deux unités (une par catégorie), classement filtré renuméroté.
  - `matches` : préliminaires triés par tour puis phase finale ; forfait marqué.

- [ ] **Step 2: Run** `pnpm test:unit -- closure-results` — Expected: FAIL.

- [ ] **Step 3: Implement** `buildClosure` en composant les fonctions existantes (aucune règle de classement réécrite) ; `loadClosure` lit `tournaments` (statut), `public_schedule`, `public_results`, `public_finals` comme `src/app/t/[slug]/classement/page.tsx`.

- [ ] **Step 4: Run** `pnpm test:unit`, `pnpm typecheck`, `pnpm lint` — Expected: PASS.

- [ ] **Step 5: Commit** `feat: résultats de clôture calculés`.

### Task 3: « Terminer le tournoi / voir les résultats » avec avertissement

**Files:**
- Modify: `src/app/espace/tournois/[id]/infos/page.tsx` (et son formulaire de statut), `src/app/espace/tournois/[id]/actions.ts`
- Create: `src/components/closure/FinishTournament.tsx`
- Test: `tests/unit/finish-tournament.test.ts`

**Interfaces:**
- Consumes : `buildClosure` (Task 2) via une lecture serveur du tournoi du chargé.
- Produces : action `finishTournament(tournamentId: string): Promise<ActionResult>` (passe `in_progress` → `finished`, puis redirige vers `/espace/tournois/<id>/resultats`) ; fonction pure `finishWarnings(units: ClosureUnit[]): string[]`.

- [ ] **Step 1: Failing test** `finishWarnings` : unités complètes → `[]` ; unité « Mixte » avec 3 rencontres sans résultat → « Mixte : 3 rencontres sans résultat » ; unité en phase finale non terminée → « Féminine : phase finale non terminée » ; non qualifiée → « Féminine : phase finale non qualifiée ».
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.** Dans l'onglet Infos, l'option « Terminé » du choix de statut est remplacée, pour un tournoi `in_progress`, par le bouton « Terminer le tournoi / voir les résultats ». Clic → panneau de confirmation listant `finishWarnings` (« Tout est joué. » si vide), boutons « Terminer le tournoi » et « Annuler » ; le focus va au premier bouton. Rien n'est bloqué. Les autres transitions restent inchangées.
- [ ] **Step 4: Run** `pnpm test:unit`, `pnpm typecheck`, `pnpm lint`, build (`.env.local` mis de côté puis restauré) — Expected: PASS.
- [ ] **Step 5: Commit** `feat: terminer le tournoi avec avertissement`.

### Task 4: Page de résultats publique

**Files:**
- Modify: `src/app/t/[slug]/page.tsx`
- Create: `src/components/closure/PublicResults.tsx`
- Test: `tests/unit/public-results-view.test.ts`

**Interfaces:**
- Consumes : `loadClosure` (Task 2), `public_national_qualifications` (Task 1).
- Produces : `publicResultsView(closure, qualified: { categoryId: string; teamName: string }[], categories): { podiums; tabs; qualified; incompleteIds: string[] }` (pure).

- [ ] **Step 1: Failing test** : unité incomplète → présente dans `incompleteIds` ; qualifiées dans l'ordre des catégories ; aucune donnée de joueur·se dans la vue (clés autorisées seulement : nom d'équipe, places, points, scores).
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.** Quand `status` ∈ {`finished`, `archived`}, `/t/<slug>` rend `PublicResults` : en-tête (nom, dates, lieu, « Terminé »), podiums (un par unité), onglets « Classement final » / « Tous les scores », mention « Résultats incomplets » par unité incomplète, section « Qualifiées pour la finale nationale » si au moins une confirmée, lien secondaire « Planning ». Sinon, page actuelle inchangée.
- [ ] **Step 4: Run** `pnpm test:unit`, `pnpm typecheck`, `pnpm lint`, build — Expected: PASS.
- [ ] **Step 5: Commit** `feat: page de résultats publique`.

### Task 5: Onglet « Résultats » — exports Excel et palmarès PDF

**Files:**
- Create: `src/app/espace/tournois/[id]/resultats/page.tsx`, `src/lib/closure/excel.ts`, `src/lib/pdf/palmares.ts`, `src/components/closure/ExportButtons.tsx`
- Modify: `src/components/espace/TournamentTabs.tsx`
- Test: `tests/unit/closure-excel.test.ts`, `tests/unit/pdf-palmares.test.ts`

**Interfaces:**
- Consumes : `buildClosure` (Task 2) ; lecture `teams` + `players` (RLS chargé) pour les participants.
- Produces : `resultsWorkbook(closure): Promise<ExcelJS.Workbook>`, `participantsWorkbook(teams: ParticipantTeam[]): Promise<ExcelJS.Workbook>`, `qualifiedWorkbook(rows: QualifiedPlayerRow[]): Promise<ExcelJS.Workbook>` (utilisé en Task 6), `palmaresDoc(closure, qualified): TDocumentDefinitions`.

- [ ] **Step 1: Failing tests** :
  - `resultsWorkbook` : une feuille par unité (nom = label, tronqué à 31 caractères, caractères interdits retirés) + feuille « Rencontres » ; colonnes Place, Équipe, Points, V, N, D, Bonus ; unité incomplète : ligne de titre « Résultats incomplets ».
  - `participantsWorkbook` : seules les équipes `confirmed`/`present`/`forfeit` ; une ligne par joueur·se.
  - valeur `=1+1` ou `+33…` écrite comme texte (pas de formule).
  - `palmaresDoc` : contient chaque podium et la section des qualifiées seulement si non vide.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.** Onglet « Résultats » visible si `finished` ou `archived` (lecture seule si `archived`), réservé à `can_manage_tournament`. Boutons : « Résultats (Excel) », « Participants (Excel) » (avertissement de Global Constraints confirmé avant téléchargement), « Palmarès (PDF) » ; fichiers fabriqués dans le navigateur (chargement à la demande comme `load-pdfmake.ts`).
- [ ] **Step 4: Run** `pnpm test:unit`, `pnpm typecheck`, `pnpm lint`, build — Expected: PASS.
- [ ] **Step 5: Commit** `feat: exports et palmarès`.

### Task 6: Qualification nationale

**Files:**
- Create: `src/components/closure/NationalQualification.tsx`, `src/app/espace/tournois/[id]/resultats/actions.ts`
- Modify: `src/app/espace/tournois/[id]/resultats/page.tsx`
- Test: `tests/unit/national-qualification.test.ts`

**Interfaces:**
- Consumes : `NationalProposal` (Task 2), RPC de Task 1, `qualifiedWorkbook` (Task 5).
- Produces : actions `confirmQualification(tournamentId, categoryId, teamId, designated, reason?)`, `cancelQualification(tournamentId, categoryId)` ; pure `qualificationRows(proposals, decisions, teams): { categoryId; proposed: string | null; why; decision: { teamId; designated; reason } | null; drift: boolean }[]`.

- [ ] **Step 1: Failing tests** `qualificationRows` : décision égale à la proposition → `drift: false` ; proposition changée après confirmation → `drift: true` ; `why: "tie"` affiché comme « Égalité à la 1re place : désignez l'équipe » ; `why: "incomplete"` → « Résultats incomplets ».
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.** Par catégorie : équipe proposée + « Confirmer » ; « Désigner une autre » (liste des équipes de la catégorie ayant pris part, motif obligatoire) ; « Annuler la confirmation » ; « La proposition a changé depuis la confirmation » si `drift`. Bouton « Exporter la liste des qualifiées » (colonnes de Global Constraints, joueur·ses des équipes confirmées). Lecture seule si `archived`.
- [ ] **Step 4: Run** `pnpm test:unit`, `pnpm typecheck`, `pnpm lint`, build — Expected: PASS.
- [ ] **Step 5: Commit** `feat: qualification nationale`.

### Task 7: Correction après clôture, parcours e2e, documentation

**Files:**
- Create: `src/components/closure/ClosedCorrection.tsx`, `tests/e2e/closure.spec.ts`
- Modify: `src/app/espace/tournois/[id]/resultats/page.tsx`, `src/app/espace/tournois/[id]/resultats/actions.ts`, `docs/deploiement.md`
- Test: `tests/e2e/closure.spec.ts`

**Interfaces:**
- Consumes : `correct_closed_*` (Task 1) ; composants de saisie existants (formulaire de résultat de la table de marque, `FinalMatchEntry`) réutilisés en mode correction.
- Produces : actions `correctClosedMatch(...)`, `correctClosedFinalPeriod(...)`, `correctClosedFinalForfeit(...)`.

- [ ] **Step 1: Write the e2e** `tests/e2e/closure.spec.ts` (aides des specs existantes ; comptes `charge54@test.local`, mot de passe « Test-ufolep-2026! ») :
  - tournoi seedé en cours, un tour saisi → « Terminer le tournoi / voir les résultats » → l'avertissement liste les rencontres manquantes → confirmer → onglet Résultats ;
  - `/t/<slug>` affiche les podiums et « Résultats incomplets » ; pas de défilement horizontal à 390 px ;
  - corriger un score avec motif → la page publique montre le nouveau score ; sans motif → message `CORRECTION_REASON_REQUIRED` ;
  - désigner une qualifiée avec motif → son nom apparaît sur `/t/<slug>` ;
  - téléchargement « Résultats (Excel) » : un fichier `.xlsx` non vide.
- [ ] **Step 2: Run** sur un build de production — Expected: FAIL (écran de correction absent).
- [ ] **Step 3: Implement** la section « Corriger un score » : choix de la rencontre (tour, atelier), saisie scores / forfait, motif obligatoire, puis appel de la fonction `correct_closed_*` adaptée. Ajouter à `docs/deploiement.md` une section « Clôture du tournoi » : migration `20261226001600_closure.sql` à appliquer **avant** la fusion, contrôles (`relrowsecurity` de `national_qualifications` = `true` ; droits `authenticated` sur les quatre fonctions d'écriture, pas `anon` ; `public_national_qualifications` exécutable par `anon`), vérifications après mise en ligne.
- [ ] **Step 4: Run** la suite e2e complète sur un build de production (deux fois pour la nouvelle spec), `pnpm test:unit`, `pnpm typecheck`, `pnpm lint` — Expected: PASS.
- [ ] **Step 5: Commit** `feat: correction après clôture, parcours e2e et documentation`.
