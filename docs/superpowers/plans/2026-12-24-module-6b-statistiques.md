# Module 6b — Statistiques, radar, audience, TIPO — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Statistiques d'un tournoi (participation, sport, organisation, audience) pour le chargé et le public, radar par équipe, journal du chrono, et titre fédéral TIPO.

**Architecture:** Les comptes de participation sont faits par la base (fonctions qui ne renvoient que des totaux). Le sport et l'organisation sont calculés dans le navigateur, à partir des lectures publiques déjà utilisées par la clôture (6a) et de deux nouvelles lectures. Le chrono écrit un journal d'actions ; la page publique incrémente un compteur journalier. Aucun calcul de statistiques sur le serveur Cloudflare.

**Tech Stack:** Next.js 16 (lire `node_modules/next/dist/docs/` avant d'écrire du code Next), React 19, TypeScript, Tailwind 4, zod 4, Supabase (Postgres, RLS, RPC), pdfmake (navigateur), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-24-module-6b-statistiques-design.md`

## Global Constraints

- Aucun calcul de statistiques sur le serveur Cloudflare (10 ms CPU par requête) : les pages serveur ne font que des lectures légères ; calculs dans le navigateur ou dans la base.
- Aucune donnée personnelle (nom, prénom, adresse, date de naissance, numéro de licence) dans une réponse de statistiques ; seulement des totaux. QPV/FRR, licences/UFOPASS/TIPO, droit à l'image : jamais publics.
- Migrations ≤ `20261226001600` sont en production : ne jamais les modifier. Nouvelles migrations : `20261227001700_tipo.sql`, `20261227001800_statistics.sql`, `20261227001900_live_journal.sql`.
- Conventions base : RLS partout ; `revoke all … from public, anon, authenticated, service_role` puis grant ; fonctions `security definer set search_path = ''` ; erreurs `P0001` traduites dans `src/lib/tournaments/errors.ts` ; journal d'audit avec identifiants seulement.
- Redéfinir une fonction existante : partir de sa **dernière** définition (`grep -l "function public.<nom>(" supabase/migrations/*.sql | tail -1`), même signature.
- Périmètre « participant·es » : joueur·ses des équipes au statut `confirmed`, `present`, `forfeit` (comme l'export Participants de 6a). Joueur·ses libres sans équipe exclu·es.
- Âge : au premier jour du tournoi (`tournaments.starts_on`), anniversaire ce jour-là compris.
- Seuil public : la participation publique n'est renvoyée que si le tournoi compte **au moins 10** joueur·ses participant·es ; sinon `null`.
- Tournoi `finished` / `archived` : calculs sportifs à `CLOSED_NOW` (`src/lib/closure/fetch.ts`) ; sinon heure du navigateur.
- Graphiques en SVG faits main, sans bibliothèque ; lisibles à 390 px sans défilement horizontal de la page ; chaque graphique a un tableau équivalent pour les lecteurs d'écran.
- Textes exacts :
  - affiliation : « TIPO » (valeur `tipo`, sans numéro) ;
  - colonne des exports 6a : « Licence / UFOPASS / TIPO » ;
  - qualification nationale : « 1 joueur·se en TIPO : licence ou UFOPASS nécessaire pour la finale nationale. » / « N joueur·ses en TIPO : licence ou UFOPASS nécessaire pour la finale nationale. » ;
  - repère : « Licences + UFOPASS : N / 250 » ;
  - donnée absente du journal : « non disponible » ;
  - onglet : « Statistiques » ; page publique : lien « Statistiques » ; bouton : « Bilan (PDF) ».
- Tranches d'âge par année (clés) : `lt11`, `11`, `12`, `13`, `14`, `15`, `16`, `17`, `gt17`. Tranches des catégories : `11-14`, `15-17` (sans avant ni après).

## Review Focus

1. Tournoi sans joueur·se ou avec moins de 10 : section publique masquée ; côté chargé zéros, taux et moyenne `null` (jamais NaN ni division par zéro) — tests Task 2 et Task 3.
2. Équipe sans rencontre jouée dans une famille d'ateliers : axe du radar `null`, affiché « — », jamais 0 ni NaN — test Task 3.
3. Journal du chrono incomplet : pause jamais reprise, lancement puis arrêt, journée sans action, tournoi joué avant la mise en ligne → « non disponible » — tests Task 5.
4. Compteur : slug inconnu ou brouillon → aucune ligne, aucune erreur visible ; deux appels simultanés → +2 ; un anonyme ne peut pas lire les comptes — tests Task 2.
5. Joueur·se passé·e de « Licence » à « TIPO » : numéro effacé ; TIPO visible dans les exports 6a et dans l'avertissement de qualification — tests Task 1.

---

### Task 1: Titre TIPO

**Files:**
- Create: `supabase/migrations/20261227001700_tipo.sql`, `tests/db/tipo.test.ts`
- Modify: `src/lib/registration/forms.ts`, `src/lib/registration/excel-template.ts`, `src/lib/registration/import-errors.ts`, `src/components/registration/TeamForm.tsx`, `src/components/registration/SoloForm.tsx`, `src/app/espace/tournois/[id]/equipes/[teamId]/page.tsx`, `src/app/espace/tournois/[id]/equipes/actions.ts`, `src/lib/tournaments/teams.ts`, `src/lib/pdf/registration-form.ts`, `src/lib/closure/excel.ts`, `src/lib/closure/qualification.ts`, `src/components/closure/NationalQualification.tsx`
- Test: `tests/unit/` (fichiers existants de ces modules + `tests/unit/tipo.test.ts`)

**Interfaces:**
- Produces: `type Affiliation = "licence" | "ufopass" | "tipo" | "none"` et `AFFILIATION_LABELS: Record<Affiliation, string>` (« Licence », « UFOPASS », « TIPO », « Aucune ») exportés de `src/lib/registration/forms.ts` ; tous les autres modules les importent (supprimer les unions locales, dont celle de `src/lib/closure/excel.ts`). `tipoWarning(count: number): string | null` dans `src/lib/closure/qualification.ts`.

- [ ] **Step 1: Tests base (rouges)** — `tests/db/tipo.test.ts` : inscription d'équipe en ligne et sur place avec un·e joueur·se `affiliation: "tipo"` acceptée, `licence_number` stocké `null` même si fourni ; `requireAffiliation` satisfait par `tipo` ; `submit_free_agent` accepte `tipo` ; import Excel accepte « TIPO » ; une valeur `"autre"` reste refusée avec le code existant.
- [ ] **Step 2: Migration** `20261227001700_tipo.sql` : remplacer les contraintes `check (affiliation in (…))` de `players` et `free_agents` par `('licence','ufopass','tipo','none')` ; redéfinir `_register_team` (dernière définition : `20261204000820_team_import.sql`) et `submit_free_agent` (`20261204000830_free_agents.sql`) en ajoutant `tipo` à la liste acceptée et en forçant `licence_number` à `null` hors `licence`/`ufopass`. Vérifier que les fonctions qui créent une équipe depuis des joueur·ses libres (`20261204000840`, `…850`) recopient la valeur sans la filtrer.
- [ ] **Step 3: Tests unitaires (rouges)** :
  - formulaire et import : `tipo` accepté, numéro masqué et vidé comme pour « Aucune » ;
  - modèle Excel : liste déroulante « Licence, UFOPASS, TIPO, Aucune » ;
  - exports 6a : en-tête « Licence / UFOPASS / TIPO », valeur « TIPO », numéro vide ;
  - `tipoWarning(0) === null`, `tipoWarning(1) === "1 joueur·se en TIPO : licence ou UFOPASS nécessaire pour la finale nationale."`, `tipoWarning(3) === "3 joueur·ses en TIPO : licence ou UFOPASS nécessaire pour la finale nationale."` ;
  - `qualificationRows` : chaque ligne porte `tipoPlayers: number` (joueur·ses en TIPO de l'équipe confirmée, sinon de l'équipe proposée).
- [ ] **Step 4: Implémenter** dans les fichiers listés ; dans `NationalQualification.tsx`, afficher `tipoWarning(row.tipoPlayers)` sous la ligne de la catégorie, sans bloquer « Confirmer » ; fiche équipe et formulaire de saisie du chargé : option « TIPO ».
- [ ] **Step 5: Vérifier** `pnpm test:db`, `pnpm test:unit`, `pnpm typecheck`, `pnpm lint` : tout passe.
- [ ] **Step 6: Commit** `feat: titre fédéral TIPO`.

### Task 2: Base — participation, compteur, familles d'ateliers

**Files:**
- Create: `supabase/migrations/20261227001800_statistics.sql`, `tests/db/statistics.test.ts`

**Interfaces:**
- Produces (RPC) :
  - `tournament_participation_stats(p_tournament_id uuid) returns jsonb` — `can_manage_tournament` sinon `P0001 FORBIDDEN` (code existant) ; forme `ParticipationStats` :
    ```
    { teams: { registered, confirmed, present, forfeit, waitlisted, online, onsite },
      players: { participants, present, forfeit },
      presenceRate: number | null,            -- present / (confirmed + present + forfeit), équipes
      byCategory: [{ categoryId, label, teams, players }],   -- ordre sort_order
      age: { average: number | null,          -- 1 décimale
             byYear: { lt11, "11", "12", "13", "14", "15", "16", "17", gt17 },
             bands: [{ band: "11-14" | "15-17", total, licence, ufopass, tipo, none }] },
      gender: { F, M, X, unknown }, mixedTeams: { mixed, total },  -- mixte = ≥ 1 F et ≥ 1 M
      geography: { qpv, frr, neither, unknown },  -- qpv = in_qpv vrai ; frr = in_frr vrai (peuvent se cumuler) ; neither = les deux faux ; unknown = sinon
      topCities: [{ city, postalCode, players }],  -- 10 au plus, tri players desc puis city
      organizations: [{ name, teams }],            -- organization non vide, tri teams desc puis name
      affiliation: { licence, ufopass, tipo, none },
      threshold: { count, target: 250 },           -- count = licence + ufopass
      image: { playersWithout, teamsConcerned } }
    ```
    `registered` = équipes hors `rejected` ; `participants` = joueur·ses du périmètre (Global Constraints).
  - `public_participation_stats(p_slug text) returns jsonb` — anonyme, tournoi non brouillon ; `null` si slug inconnu/brouillon ou moins de 10 participant·es ; sinon `{ teams, players, byCategory: [{ categoryId, label, teams, players }], averageAge, girls, boys, cities }` (`cities` = nombre de communes distinctes).
  - table `page_views (tournament_id uuid references tournaments on delete cascade, day date, views int not null default 0, primary key (tournament_id, day))`, RLS sans politique pour anon ; `record_page_view(p_slug text) returns void` — anonyme ; tournoi inconnu ou brouillon : ne fait rien ; sinon `insert … on conflict do update set views = views + 1` pour `current_date` (fuseau `Europe/Paris`).
  - `tournament_page_views(p_tournament_id uuid) returns jsonb` — `can_manage_tournament` ; `{ total, days: [{ day: "YYYY-MM-DD", views }] }` tri par jour.
  - `public_workshop_families(p_slug text) returns jsonb` — anonyme, tournoi non brouillon ; `[{ workshopId, familyId, familyLabel, familyOrder, rule }]` (`rule` = `workshops.rule`).

- [ ] **Step 1: Tests base (rouges)** — `tests/db/statistics.test.ts`, avec un jeu de données construit dans le test (dates de naissance couvrant `lt11` … `gt17` et un anniversaire le jour du tournoi, F/M/X/null, QPV/FRR/inconnu, licence/UFOPASS/TIPO/aucune, équipes refusée, en attente, forfait, présente, sur place) :
  - totaux exacts de chaque champ ; tranche `11-14` exclut 10 et 15 ans ;
  - tournoi vide : zéros, `presenceRate` et `age.average` `null` ;
  - outsider authentifié → `FORBIDDEN` ; architecte et chargé → OK ;
  - public : 9 participant·es → `null`, 10 → objet sans aucune clé QPV/FRR/affiliation/image ; brouillon → `null` ;
  - `record_page_view` : deux appels → `views = 2` ; slug inconnu → aucune ligne, pas d'erreur ; anon ne peut ni lire `page_views` ni appeler `tournament_page_views` ;
  - aucune réponse ne contient un nom, prénom, adresse ou date de naissance (recherche des valeurs du jeu de test dans le JSON).
- [ ] **Step 2: Migration** `20261227001800_statistics.sql` (fonctions SQL agrégées, une requête par bloc ; droits selon Global Constraints).
- [ ] **Step 3: Vérifier** `pnpm test:db` : tout passe.
- [ ] **Step 4: Commit** `feat: statistiques de participation et compteur de consultations`.

### Task 3: Domaine — statistiques sportives et radar

**Files:**
- Create: `src/lib/stats/sport.ts`, `src/lib/stats/fetch.ts`, `src/lib/stats/schemas.ts`, `tests/unit/stats-sport.test.ts`, `tests/unit/stats-fetch.test.ts`

**Interfaces:**
- Consumes: `fetchClosure` / `buildClosure` / `ClosureMatch` (`src/lib/closure/*`), `computeStandings` (`src/domain/ranking/standings.ts`), `computeMatchPoints` / `ScoringRule` (`src/domain/scoring/*`), RPC `public_workshop_families`, `public_participation_stats` (Task 2).
- Produces:
  - `src/lib/stats/schemas.ts` : zod `participationStatsSchema`, `publicParticipationSchema`, `pageViewsSchema`, `workshopFamiliesSchema` (formes de Task 2) et leurs types `ParticipationStats`, `PublicParticipation`, `PageViews`, `WorkshopFamily`.
  - `maxMatchPoints(rule: ScoringRule): number` — points du meilleur résultat possible d'une rencontre selon la règle (gagnant en duel, 1re place, contrat réussi, coopération réussie), sans le doublement des points.
  - `buildSportStats(input: SportInput): SportStats` avec
    ```ts
    type SportInput = { closure: Closure; snapshot: ClosureSnapshot; results: PublicResults; finals: PublicFinals | null;
                        families: WorkshopFamily[]; now: Date };
    type RadarAxis = { familyId: string; label: string; value: number | null };   // 0..1, null si aucune rencontre jouée
    type TeamSport = { teamId: string; name: string; categoryId: string; groupId: string; rank: number; points: number;
                       wins: number; draws: number; losses: number; goalsFor: number; goalsAgainst: number;
                       biggestWin: number | null; longestWinStreak: number; ruptures: number; story: number;
                       finalsPath: string | null; radar: RadarAxis[] };
    type RankStep = { round: number; ranks: { teamId: string; rank: number }[] };
    type WorkshopSport = { workshopId: string; label: string; familyLabel: string; played: number;
                           averageScore: number | null; drawShare: number | null; successRate: number | null;
                           averageGap: number | null };
    type GroupHighlights = { groupId: string; label: string; bestAttack: { teamId: string; goalsFor: number } | null;
                             bestDefense: { teamId: string; goalsAgainst: number } | null;
                             biggestWin: { teamIds: [string, string]; gap: number; workshop: string } | null };
    type SportStats = { teams: TeamSport[]; rankEvolution: { groupId: string; label: string; steps: RankStep[] }[];
                        workshops: WorkshopSport[]; closestWorkshopId: string | null; highlights: GroupHighlights[] };
    ```
  - `fetchSportStats(supabase: SupabaseClient, slug: string, opts: { closed: boolean }): Promise<{ ok: true; stats: SportStats } | { ok: false; reason: "no_schedule" | "read_error" }>` — mêmes lectures que `fetchClosure` plus `public_workshop_families` ; jamais de résultat partiel.

- [ ] **Step 1: Tests (rouges)** — `stats-sport.test.ts` sur un instantané réel construit comme dans `tests/unit/closure-results.test.ts` :
  - radar : une équipe gagne 1 duel sur 2 en Classique → axe 0,5 ; aucune rencontre en Rupture → `null` ; défi à points doubles compté sans doublement (≤ 1) ;
  - rang tour après tour : `steps.length` = nombre de tours joués du groupe ; rang au tour 1 = classement calculé sur les seuls résultats du tour 1 ;
  - ateliers : part de nuls, écart moyen, `closestWorkshopId` = plus petit écart moyen ; atelier sans rencontre jouée → champs `null`, exclu du « plus disputé » ;
  - plus large victoire, série de victoires, meilleure attaque/défense par groupe ; égalité → première équipe du classement ;
  - groupe fusionné (rencontres entre catégories) : un seul groupe, ses équipes des deux catégories.
- [ ] **Step 2: Tests (rouges)** — `stats-fetch.test.ts` : lecture en erreur ou de forme invalide → `read_error` ; planning non publié → `no_schedule` ; `closed: true` → calcul à `CLOSED_NOW`.
- [ ] **Step 3: Implémenter** ; rang tour après tour = `computeStandings` sur les résultats des tours ≤ r, `now` = fin du tour r.
- [ ] **Step 4: Vérifier** `pnpm test:unit`, `pnpm typecheck`, `pnpm lint`.
- [ ] **Step 5: Commit** `feat: statistiques sportives et radar`.

### Task 4: Graphiques SVG

**Files:**
- Create: `src/components/stats/RadarChart.tsx`, `src/components/stats/RankLineChart.tsx`, `src/components/stats/BarChart.tsx`, `src/lib/stats/chart-geometry.ts`, `tests/unit/chart-geometry.test.ts`

**Interfaces:**
- Produces:
  - `radarPoints(values: (number | null)[], radius: number): { x: number; y: number }[]` (axe `null` → point au centre, marqué « — » dans la légende) ;
  - `<RadarChart axes: RadarAxis[] compare?: RadarAxis[] title: string />`, `<RankLineChart series: { label: string; ranks: (number | null)[] }[] rounds: number[] title: string />`, `<BarChart bars: { label: string; value: number }[] title: string />` ; chacun rend un `<svg role="img" aria-label={title}>` en `viewBox` (largeur fluide) et un `<table className="sr-only">` équivalent.

- [ ] **Step 1: Tests (rouges)** — `radarPoints([1, 0.5, null], 100)` : premier point en haut à `(0, -100)`, deuxième à 50 du centre, troisième au centre ; 0 axe → `[]` ; `niceTicks(max)` pour les barres (0 → `[0]`).
- [ ] **Step 2: Implémenter** géométrie et composants (couleurs du thème via variables CSS existantes).
- [ ] **Step 3: Vérifier** `pnpm test:unit`, `pnpm typecheck`, `pnpm lint`.
- [ ] **Step 4: Commit** `feat: graphiques radar, rang et barres`.

### Task 5: Journal du chrono et organisation

**Files:**
- Create: `supabase/migrations/20261227001900_live_journal.sql`, `tests/db/live-journal.test.ts`, `src/lib/stats/organisation.ts`, `tests/unit/stats-organisation.test.ts`

**Interfaces:**
- Produces (base) :
  - table `live_events (id bigint generated always as identity primary key, tournament_id uuid not null references tournaments on delete cascade, at timestamptz not null default now(), kind text not null check (kind in ('launch','pause','resume','stop','delay','status')), day_index int, slot jsonb, delay_minutes int, status text)` ; aucune mise à jour ni suppression (pas de grant) ; RLS select pour `can_manage_tournament`.
  - `live_launch`, `live_launch_final` (dernière définition : `20261223001200_finals.sql`), `live_pause`, `live_resume`, `live_stop`, `live_set_delay` (`20261213001100_live.sql`) redéfinies : même signature, même comportement, plus une insertion dans `live_events` dans la même transaction (`launch` avec `day_index` et `slot` = `{ kind, round, breakIndex, slotSeconds }` ; `delay` avec `delay_minutes`).
  - déclencheur `after update of status on tournaments` → ligne `kind = 'status'`, `status = new.status`.
  - `tournament_organisation_stats(p_tournament_id uuid) returns jsonb` — `can_manage_tournament` ; `{ events: [{ at, kind, dayIndex, slot, delayMinutes, status }], corrections: { total, afterClose: number | null }, staffCount, resultsByWorkshop: [{ workshopId, label, entered, planned }] }` ; `afterClose` = corrections postérieures au dernier événement `status = 'finished'`, `null` s'il n'y en a pas ; `staffCount` = accès staff actifs du tournoi.
- Produces (navigateur) : `dayTimings(events: LiveEvent[], snapshot: ClosureSnapshot): DayTiming[]` avec `type DayTiming = { dayIndex: number; plannedMinutes: number; actual: { start: string; end: string; minutes: number; gapMinutes: number; pausedMinutes: number; manualDelays: number } | null }` ; `cumulatedGap(days: DayTiming[]): number | null` (`null` si aucune journée mesurée).

- [ ] **Step 1: Tests base (rouges)** — chaque fonction du chrono écrit exactement une ligne du bon `kind` ; un échec de la fonction (créneau invalide) n'écrit rien ; passage en `finished` écrit `status` ; outsider ne lit pas `live_events` ; `afterClose` compte une correction faite après la fin, `null` sans événement de fin.
- [ ] **Step 2: Migration** `20261227001900_live_journal.sql`.
- [ ] **Step 3: Tests unitaires (rouges)** — `dayTimings` : début = premier lancement du jour ; fin = lancement du dernier créneau + sa durée + pauses de ce créneau, ou l'arrêt s'il arrive avant ; pause jamais reprise → comptée jusqu'à l'arrêt ou la fin ; journée sans événement → `actual: null` ; `cumulatedGap` = somme des écarts mesurés.
- [ ] **Step 4: Implémenter** `src/lib/stats/organisation.ts`.
- [ ] **Step 5: Vérifier** `pnpm test:db`, `pnpm test:unit`, `pnpm typecheck`, `pnpm lint` ; e2e `tests/e2e/live.spec.ts` passe.
- [ ] **Step 6: Commit** `feat: journal du chrono et statistiques d'organisation`.

### Task 6: Page publique « Statistiques » et compteur

**Files:**
- Create: `src/app/t/[slug]/statistiques/page.tsx`, `src/components/stats/PublicStats.tsx`, `src/components/stats/PageViewPing.tsx`, `tests/unit/public-stats-view.test.ts`, `src/lib/stats/public-view.ts`
- Modify: les pages publiques de `src/app/t/[slug]/` (lien « Statistiques » sur la page du tournoi et la page de résultats ; `<PageViewPing slug />` sur chaque page publique)

**Interfaces:**
- Consumes: `fetchSportStats` (Task 3), `public_participation_stats` / `publicParticipationSchema` (Tasks 2–3), graphiques (Task 4), `RankingTable` (`src/components/results/RankingTable.tsx`).
- Produces: `publicStatsView(stats: SportStats, participation: PublicParticipation | null, categories): PublicStatsView` (pur) ; `<PageViewPing slug />` appelle `record_page_view` une fois au montage, ignore les erreurs.

- [ ] **Step 1: Tests (rouges)** — `publicStatsView` : participation `null` → section absente ; sélecteur d'équipe trié par groupe puis rang ; radar de comparaison limité aux équipes du même groupe ; aucun champ autre que ceux de `PublicParticipation`.
- [ ] **Step 2: Implémenter** : page serveur = lecture légère du tournoi (404 si brouillon ou inconnu) ; `PublicStats` (client) lit et calcule ; textes de chargement et d'erreur repris de `PublicResults` ; sections : radar (sélecteur, comparaison), évolution du rang, faits marquants, ateliers, participation.
- [ ] **Step 3: Vérifier** `pnpm test:unit`, `pnpm typecheck`, `pnpm lint`, `pnpm build` (`.env.local` mis de côté puis remis).
- [ ] **Step 4: Commit** `feat: page publique des statistiques et compteur de consultations`.

### Task 7: Onglet « Statistiques » du chargé et Bilan PDF

**Files:**
- Create: `src/app/espace/tournois/[id]/statistiques/page.tsx`, `src/components/stats/ManagerStats.tsx`, `src/lib/pdf/bilan.ts`, `tests/unit/pdf-bilan.test.ts`, `src/lib/stats/manager-view.ts`, `tests/unit/manager-stats-view.test.ts`
- Modify: `src/components/espace/TournamentTabs.tsx`

**Interfaces:**
- Consumes: Tasks 2–5 ; `requireTournamentManager` ; `loadPdfMake` / `src/lib/pdf/common.ts` ; `ExportAction` (`src/components/closure/ExportButtons.tsx`).
- Produces: `managerStatsView(input: { participation: ParticipationStats; sport: SportStats | null; organisation: OrganisationStats; days: DayTiming[]; views: PageViews }): ManagerStatsView` (pur) ; `bilanDoc(view: ManagerStatsView, opts: { tournament; colors? }): TDocumentDefinitions`.

- [ ] **Step 1: Tests (rouges)** — `managerStatsView` : repère « Licences + UFOPASS : 212 / 250 » ; journée sans mesure → « non disponible » ; `afterClose: null` → seule la ligne du total ; taux de présence `null` → « — ». `bilanDoc` : contient participation, podiums, organisation, audience ; ne contient aucun nom de joueur·se (vérifier sur le texte du document).
- [ ] **Step 2: Implémenter** : onglet « Statistiques » visible pour tout statut sauf `draft` ; page serveur légère (accès + statut) ; `ManagerStats` (client) lit les quatre sources et calcule ; sections Participation, Sport, Organisation, Audience ; bouton « Bilan (PDF) » via `ExportAction`.
- [ ] **Step 3: Vérifier** `pnpm test:unit`, `pnpm typecheck`, `pnpm lint`, `pnpm build`.
- [ ] **Step 4: Commit** `feat: onglet statistiques et bilan PDF`.

### Task 8: Parcours e2e et documentation

**Files:**
- Create: `tests/e2e/statistics.spec.ts`
- Modify: `docs/deploiement.md` (section « Statistiques »)

- [ ] **Step 1: e2e** — tournoi du jeu e2e : saisie d'un joueur en TIPO (formulaire chargé) ; avertissement TIPO dans l'onglet Résultats après fin ; page publique `/t/<slug>/statistiques` (radar, rang, ateliers) ; compteur : deux visites publiques → l'onglet chargé affiche 2 de plus ; onglet chargé : sections et téléchargement « Bilan (PDF) » (en-tête `%PDF`) ; lancement / pause / reprise du chrono puis durée réelle affichée ; 390 px sans défilement horizontal sur la page publique et l'onglet.
- [ ] **Step 2: Documentation** — `docs/deploiement.md` : migrations 1700, 1800, 1900 ; nouvelles fonctions et leurs droits ; règle du seuil public de 10 ; journal du chrono valable pour les tournois joués après la mise en ligne.
- [ ] **Step 3: Vérifier** `pnpm test:unit`, `pnpm test:db`, `pnpm typecheck`, `pnpm lint`, `pnpm build`, e2e complet (`.env.local` mis de côté puis remis).
- [ ] **Step 4: Commit** `test: parcours statistiques et documentation`.
