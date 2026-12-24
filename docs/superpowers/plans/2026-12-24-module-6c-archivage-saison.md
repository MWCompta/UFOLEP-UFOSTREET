# Module 6c — Tournoi qualifiant, archivage, saison, doublons, badges — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Option « tournoi qualifiant pour la finale nationale », archivage manuel/automatique (avec suspension et archivage en lot), tableau de bord de saison avec fidélisation, détection des personnes en double, badges de fidélité.

**Architecture:** Tout comptage et toute reconnaissance de personne se font dans la base (fonctions `security definer` qui ne renvoient que des totaux, sauf la liste des doublons et les badges réservés à ceux qui gèrent les tournois). L'archivage automatique est une tâche `pg_cron` nocturne. Les pages serveur ne font que des lectures légères ; mise en forme et export Excel dans le navigateur.

**Tech Stack:** Next.js 16 (lire `node_modules/next/dist/docs/` avant d'écrire du code Next), React 19, TypeScript, Tailwind 4, zod 4, Supabase (Postgres, RLS, RPC, extensions `pg_cron`, `unaccent`, `fuzzystrmatch`), exceljs (navigateur), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-24-module-6c-archivage-saison-design.md`

## Global Constraints

- Serveur Cloudflare : 10 ms CPU par requête ; aucun calcul de statistiques ou de reconnaissance de personnes côté serveur Next.
- Migrations ≤ `20261227001900` sont en production : ne jamais les modifier. Nouvelles migrations : `20261228002000_national_qualifier.sql`, `20261228002100_archive.sql`, `20261228002200_season.sql`, `20261228002300_duplicates_badges.sql`.
- Conventions base : RLS partout ; `revoke all … from public, anon, authenticated, service_role` puis grant minimal ; fonctions `security definer set search_path = ''` ; erreurs `P0001` traduites dans `src/lib/tournaments/errors.ts` ; redéfinir une fonction = partir de sa **dernière** définition (`grep -l "function public.<nom>(" supabase/migrations/*.sql | tail -1`), même signature, seul le changement voulu.
- Aucune suppression ni anonymisation de données personnelles (non-objectif décidé).
- Reconnaissance d'une personne : clé = nom + prénom + date de naissance, normalisés (minuscules, sans accents via `unaccent`, espaces multiples réduits, tirets et apostrophes remplacés par un espace, `btrim`), **plus** les liens « même personne » décidés (transitifs).
- « Participation » pour la fidélisation et les badges : joueur·se d'une équipe au statut `present` d'un tournoi `finished` ou `archived`.
- Tableau de bord : chiffres de participation uniquement sur les tournois `finished`/`archived` de la saison et du périmètre ; tableau comparatif sur tous les non-brouillons. Pour un tournoi terminé, mêmes définitions que 6b (`_stat_participants` : équipes `confirmed`, `present`, `forfeit`).
- Périmètre : architecte = national ou un comité ; `committee_manager` / `tournament_manager` = leurs comités (`role_assignments.committee_id`). Vue nationale réservée à l'architecte.
- Seuils des badges de nombre (N = participations passées, même dispositif, toutes saisons et tous comités, date de fin < `starts_on` du tournoi courant) : `1, 2, 3, 4, 5, 7, 10, 15, 20` ; seul le plus haut atteint s'affiche.
- Textes exacts :
  - création : « Ce tournoi désigne-t-il l'équipe (ou les équipes) envoyée(s) à la finale nationale ? » ; aide : « Non pour un tournoi intermédiaire qui qualifie seulement pour une finale départementale. » ;
  - erreur `NOT_NATIONAL_QUALIFIER` : « Ce tournoi n'est pas qualifiant pour la finale nationale. » ;
  - erreur `QUALIFICATIONS_EXIST` : « Annulez d'abord les qualifications confirmées. » ;
  - erreur `ARCHIVED` : « Ce tournoi est archivé : il ne peut plus être modifié. » ;
  - bouton : « Archiver le tournoi » ; confirmation : « Le tournoi passera en lecture seule pour tout le monde. Cette action est définitive. » ; ajout si qualification non confirmée : « Aucune qualification nationale ne pourra plus être confirmée. » ;
  - « Archivage automatique le <date longue> » ; « Archivage automatique suspendu : qualification nationale à confirmer » ;
  - architecte : liste « Archivage suspendu », bouton « Archiver tous ces tournois » ;
  - tableau de bord : page « Saison », section « Personnes en double possible », boutons « C'est la même personne » / « Personnes différentes », liste « Décisions prises » ; vide : « Aucun tournoi pour cette saison » ; limite : « Une faute de frappe dans un nom ou une date fait compter deux personnes : vérifiez les personnes en double possible. » ;
  - badge autre comité : libellé accessible « Déjà venu·e à un UFOSTREET dans un autre département » ; badges de nombre : libellé « N UFOSTREET déjà faits » (N = 1 : « 1 UFOSTREET déjà fait »).
- Valeurs non calculables : « — » ; jamais NaN.
- Pages lisibles à 390 px sans défilement horizontal de la page.

## Review Focus

1. Tournoi passé à « Non qualifiant » puis remis à « Oui » : la section qualification revient, les décisions éventuelles intactes ; « Non » refusé tant qu'une qualification est confirmée — tests Task 1.
2. Tournoi clôturé en retard (clôture 40 j après la fin) : pas archivé la nuit même ; tournoi qualifiant avec une catégorie sans qualifiée : suspendu ; catégorie sans équipe présente : ne suspend pas — tests Task 2.
3. Saison sans tournoi terminé, comité sans tournoi, tournoi sans joueur·se : zéros, taux `null`, aucune erreur ; un chargé ne peut pas lire un autre comité ni la vue nationale — tests Task 3.
4. Même personne écrite « Élodie Martin-Durand » et « elodie  martin durand » : une seule personne sans décision ; « Mohamed » / « Mohammed » même date : paire proposée ; décision « différentes » : la paire ne revient plus — tests Task 4.
5. Joueur·se ayant 6 participations passées : badge 5 ; participation dans une équipe forfait ou un tournoi non terminé : non comptée ; participation le même jour (tournoi courant) : non comptée — tests Task 5.

---

### Task 1: Option « tournoi qualifiant pour la finale nationale »

**Files:**
- Create: `supabase/migrations/20261228002000_national_qualifier.sql`
- Modify: `src/domain/tournament/settings.ts` (clé `nationalQualifier`), `src/lib/tournaments/forms.ts`, `src/app/espace/tournois/nouveau/page.tsx`, `src/app/espace/tournois/actions.ts`, `src/app/espace/tournois/[id]/infos/page.tsx`, `src/app/espace/tournois/[id]/actions.ts`, `src/app/espace/tournois/[id]/resultats/page.tsx`, `src/lib/tournaments/errors.ts`
- Test: `tests/db/national-qualifier.test.ts`, `tests/unit/tournament-settings.test.ts` (ou fichier existant des réglages)

**Interfaces:**
- Produces: `TournamentSettings.nationalQualifier: boolean` (zod : `z.boolean().default(true)`, de sorte que les réglages stockés sans la clé restent valides et valent `true`) ; `defaultSettings()` ne fixe pas la valeur (la création l'exige) ; helper `isNationalQualifier(settings): boolean`.
- DB : `_qualification_check(uuid)` redéfinie : après les contrôles existants, `NOT_NATIONAL_QUALIFIER` si `settings->>'nationalQualifier' = 'false'`. Trigger `tournaments_national_qualifier_guard` (before update) : si la valeur passe à `false` et qu'il existe une ligne `national_qualifications` pour ce tournoi → `QUALIFICATIONS_EXIST`.

- [ ] **Step 1: Tests base** — confirmer une qualification sur un tournoi `finished` avec `nationalQualifier=false` → `NOT_NATIONAL_QUALIFIER` ; sans la clé → accepté (comportement actuel) ; passer à `false` avec une qualification confirmée → `QUALIFICATIONS_EXIST` ; après annulation → accepté ; repasser à `true` → la qualification redevient possible. `duplicate_tournament` recopie la clé (vérifier, corriger seulement si nécessaire).
- [ ] **Step 2: Tests unitaires** — réglages sans clé → `nationalQualifier === true` et `settingsValid` reste vrai ; schéma de création : champ absent → erreur de formulaire ; « oui » / « non » → booléen.
- [ ] **Step 3: Migration + UI** — création : boutons radio Oui / Non obligatoires, aucun pré-coché, texte et aide exacts ; infos du tournoi : même question, modifiable à tout statut sauf `archived` (lecture seule alors), enregistrée via `mergeSettings` existant ; onglet Résultats : `NationalQualification`, son export et l'avertissement TIPO non affichés quand `false`. Erreurs traduites.
- [ ] **Step 4: Vérifier** `pnpm test:db`, `pnpm test:unit`, `pnpm typecheck`, `pnpm lint`.
- [ ] **Step 5: Commit** `feat: option tournoi qualifiant pour la finale nationale`.

### Task 2: Archivage manuel, automatique, suspendu et en lot

**Files:**
- Create: `supabase/migrations/20261228002100_archive.sql`, `src/lib/tournaments/archive.ts`, `src/components/closure/ArchiveTournament.tsx`, `src/app/admin/archivage/page.tsx` (+ client component)
- Modify: `src/app/espace/tournois/[id]/resultats/page.tsx` (bouton et date), `src/app/admin/layout.tsx` (lien), `src/lib/tournaments/errors.ts`, `docs/deploiement.md`
- Test: `tests/db/archive.test.ts`, `tests/unit/archive.test.ts`

**Interfaces:**
- DB (toutes `security definer`) :
  - `archive_due_on(p_tournament_id uuid) returns date` = `greatest(ends_on, date de clôture) + 30`, date de clôture = date (Europe/Paris) du dernier `live_events` `kind='status'`, `status='finished'` ; à défaut `ends_on`.
  - `archive_suspended(p_tournament_id uuid) returns boolean` = tournoi qualifiant (clé absente = qualifiant) **et** il existe une catégorie ayant au moins une équipe éligible à la qualification (même condition d'éligibilité que `confirm_national_qualification`) sans ligne `national_qualifications`.
  - `archive_tournament(p_tournament_id uuid) returns void` — chargé du tournoi ou architecte ; `finished` → `archived` (sinon `INVALID_STATUS_TRANSITION`) ; révoque les `staff_tokens` non révoqués (`revoked_at = now()`) ; même si suspendu.
  - `archive_tournaments(p_ids uuid[]) returns int` — architecte seulement (`FORBIDDEN` sinon) ; archive ceux de la liste qui sont `finished`, renvoie le nombre archivé.
  - `archive_suspended_list(p_committee_id uuid, p_season_id uuid) returns jsonb` — architecte ; `[{tournamentId, name, committee, endsOn, dueOn}]` des tournois `finished`, échéance passée, suspendus ; filtres `null` = tous.
  - `auto_archive_tournaments() returns int` — sans droit pour personne sauf le propriétaire ; archive les `finished` dont `archive_due_on < current_date` (Europe/Paris) et non suspendus ; planifiée par `cron.schedule('auto-archive-tournaments', '0 2 * * *', 'select public.auto_archive_tournaments()')` (02:00 UTC).
  - Garde : trigger sur `tournaments` (before update) → `ARCHIVED` si `old.status = 'archived'`. Vérifier par tests que catégories, ateliers, équipes, joueur·ses, planning, résultats d'un tournoi archivé refusent l'écriture ; compléter les gardes existantes seulement où un test échoue.
- TS : `archiveInfo(input: { status; dueOn: string | null; suspended: boolean }): { kind: "due"; label: string } | { kind: "suspended" } | null` dans `src/lib/tournaments/archive.ts`.

- [ ] **Step 1: Tests base** — archivage manuel par le chargé (statut, jetons staff révoqués) ; par un autre chargé → `FORBIDDEN` ; tournoi non terminé → `INVALID_STATUS_TRANSITION` ; tournoi archivé : mise à jour des infos → `ARCHIVED` ; `auto_archive_tournaments` : fin il y a 31 j → archivé ; fin il y a 31 j mais clôture il y a 10 j → non ; qualifiant sans qualifiée dans une catégorie avec équipe présente → non (suspendu) ; même cas avec `nationalQualifier=false` → archivé ; catégorie sans équipe présente → ne suspend pas ; `archive_tournaments` par un chargé → `FORBIDDEN`, par l'architecte → nombre exact, ignore les non-`finished` ; `archive_suspended_list` filtrée par comité/saison ; l'extension `pg_cron` et la tâche existent.
- [ ] **Step 2: Tests unitaires** `archiveInfo` (date longue en français, suspendu, null pour les autres statuts).
- [ ] **Step 3: Migration + UI** — onglet Résultats d'un tournoi terminé : bouton « Archiver le tournoi » + confirmation (texte exact, ajout si suspendu) ; ligne « Archivage automatique le … » ou « Archivage automatique suspendu : … » ; page architecte « Archivage suspendu » avec filtres comité/saison, liste, bouton « Archiver tous ces tournois » + confirmation avec le nombre. `docs/deploiement.md` : activation de `pg_cron` (migration), vérification de la tâche (`select jobname, schedule from cron.job`).
- [ ] **Step 4: Vérifier** `pnpm test:db`, `pnpm test:unit`, `pnpm typecheck`, `pnpm lint`.
- [ ] **Step 5: Commit** `feat: archivage manuel, automatique et en lot`.

### Task 3: Identité des personnes et statistiques de saison (base)

**Files:**
- Create: `supabase/migrations/20261228002200_season.sql`
- Test: `tests/db/season.test.ts`

**Interfaces:**
- Extensions : `unaccent`, `fuzzystrmatch` (schéma `extensions`).
- `_person_name_key(p_text text) returns text` (immutable : normalisation ci-dessus) ; `_person_key(p_last text, p_first text, p_birth date) returns text`.
- Table `person_links (player_a uuid, player_b uuid, same boolean not null, decided_by uuid, decided_at timestamptz default now(), primary key (player_a, player_b), check (player_a < player_b))` — RLS, lecture par architecte seulement, aucune écriture directe (fonctions de Task 4).
- `_person_ids(p_player_ids uuid[]) returns table (player_id uuid, person_id text)` — personne = composante connexe des clés égales et des liens `same = true` (récursif) ; `person_id` = plus petite clé de la composante.
- `season_stats(p_season_id uuid, p_committee_id uuid) returns jsonb` ; `p_committee_id null` = national (architecte seulement) ; sinon architecte ou rôle `committee_manager`/`tournament_manager` sur ce comité ; sinon `FORBIDDEN`. Forme :
  `{ tournaments: { total, byStatus: {registration_open, registration_closed, in_progress, finished, archived} }, participation: { tournamentsCounted, teams: {registered, present, online, onsite, mixed}, players: {participants, present}, presenceRate, girls, boys, averageAge, byYear: {lt11..gt17}, bands: {"11-14": {licence, ufopass, tipo, none}, "15-17": {…}}, affiliation: {licence, ufopass, tipo, none}, qpv, frr, imageConsent }, loyalty: { distinctPersons, returningPersons }, rows: [{ tournamentId, name, committee, startsOn, status, nationalQualifier, teams, participants, presenceRate, girlsShare, licencesUfopass, returningShare }], cities: [{ city, postalCode, players }] }` — mêmes définitions et clés que `tournament_participation_stats` (6b) ; `rows` triées par date ; pour un tournoi non terminé : `participants` = joueur·ses inscrit·es (équipes non refusées), taux et parts `null` ; `returningShare` = part des personnes présentes déjà présentes à un tournoi **antérieur** de la saison et du périmètre.

- [ ] **Step 1: Tests** — clé : « Élodie Martin-Durand » = « elodie  martin durand » ; lien `same` transitif (A~B, B~C → une personne) ; saison avec 2 tournois terminés + 1 ouvert : participation sur les 2 seuls, ligne du tournoi ouvert présente avec taux `null` ; personne présente aux 2 → `returningPersons = 1`, `returningShare` du 2e > 0, du 1er = 0 ; personne d'équipe forfait non comptée dans `loyalty` ; saison vide → zéros, taux/moyenne `null` ; chargé du comité A sur comité B → `FORBIDDEN` ; chargé sur national → `FORBIDDEN` ; anon → refus ; aucune donnée nominative dans la réponse (recherche des noms du jeu de test dans le JSON).
- [ ] **Step 2: Migration** — réutiliser `_stat_participants` ; index utiles.
- [ ] **Step 3: Vérifier** `pnpm test:db` ; reset + re-seed.
- [ ] **Step 4: Commit** `feat: statistiques de saison et identité des personnes`.

### Task 4: Personnes en double possible (base)

**Files:**
- Create: `supabase/migrations/20261228002300_duplicates_badges.sql` (partie doublons)
- Test: `tests/db/duplicates.test.ts`

**Interfaces:**
- `season_duplicate_candidates(p_season_id uuid, p_committee_id uuid) returns jsonb` — même contrôle d'accès que `season_stats` ; paires de fiches `players` de deux **tournois différents** du même dispositif, les deux dans la saison et le périmètre (pour un non-architecte : les deux dans ses comités), clés différentes, sans lien décidé, et : (a) même date de naissance et `levenshtein(nom+prénom normalisés) between 1 and 2` ; ou (b) mêmes nom+prénom normalisés et date différente d'un seul chiffre (format AAAAMMJJ) ou jour/mois inversés. Forme : `[{ a: {playerId, firstName, lastName, birthDate, tournament, startsOn}, b: {…} }]`, limitée à 200 paires.
- `decide_person_pair(p_player_a uuid, p_player_b uuid, p_same boolean) returns void` — accès : voir les deux fiches (architecte, ou les deux tournois dans ses comités) ; ordonne `a < b` ; upsert ; tracé (`decided_by`).
- `undo_person_pair(p_player_a uuid, p_player_b uuid) returns void` ; `season_person_decisions(p_season_id uuid, p_committee_id uuid) returns jsonb` (décisions visibles, même forme + `same`, `decidedAt`).

- [ ] **Step 1: Tests** — « Mohamed »/« Mohammed » même date : paire ; mêmes noms, 2014-03-05 / 2014-05-03 : paire ; 2014-03-05 / 2014-03-06 : paire ; noms identiques normalisés et même date : pas de paire (même personne) ; deux fiches du même tournoi : pas de paire ; décision `false` → la paire disparaît ; `true` → disparaît et `season_stats.loyalty` compte une personne ; `undo` → la paire revient ; chargé : ne voit pas une paire dont une fiche est dans un autre comité, `decide_person_pair` dessus → `FORBIDDEN` ; anon → refus.
- [ ] **Step 2: Migration**.
- [ ] **Step 3: Vérifier** `pnpm test:db`.
- [ ] **Step 4: Commit** `feat: personnes en double possible`.

### Task 5: Badges de fidélité

**Files:**
- Modify: `supabase/migrations/20261228002300_duplicates_badges.sql` (partie badges, même fichier non encore en production)
- Create: `src/lib/loyalty/badges.ts`, `src/components/loyalty/LoyaltyBadge.tsx`, `src/components/loyalty/OtherCommitteeBadge.tsx`
- Modify: `src/app/espace/tournois/[id]/equipes/page.tsx`, `src/app/espace/tournois/[id]/equipes/[teamId]/page.tsx`, `src/app/espace/tournois/[id]/inscriptions/page.tsx`
- Test: `tests/db/badges.test.ts`, `tests/unit/loyalty-badges.test.ts`, `tests/unit/loyalty-badge-render.test.tsx`

**Interfaces:**
- DB : `tournament_player_badges(p_tournament_id uuid) returns jsonb` — `can_manage_tournament` sinon `FORBIDDEN` ; `[{ playerId, previous: int, otherCommittee: boolean }]` pour les joueur·ses des équipes du tournoi (tous statuts) ; `previous` = nombre de tournois distincts (même `program_id`, `finished`/`archived`, `ends_on < starts_on` du tournoi courant) où la même personne (`_person_ids`) était dans une équipe `present` ; `otherCommittee` = au moins un de ces tournois d'un autre `committee_id`.
- TS : `LOYALTY_TIERS = [1, 2, 3, 4, 5, 7, 10, 15, 20] as const` ; `loyaltyTier(previous: number): (typeof LOYALTY_TIERS)[number] | null` ; `loyaltyLabel(tier): string` (textes exacts) ; schéma zod de la réponse.
- Composants : `LoyaltyBadge({ tier })` — SVG, 9 dessins de plus en plus travaillés (couleur de base croissante, bordure, motif, étoiles ou rayons pour 10, 15, 20), chiffre au centre, `role="img"` + `aria-label` = `loyaltyLabel` ; `OtherCommitteeBadge()` — forme différente (petite pastille contour), libellé exact.

- [ ] **Step 1: Tests base** — 6 participations passées → `previous = 6` ; équipe forfait passée, tournoi passé non terminé, tournoi d'un autre dispositif, tournoi se terminant après le début du courant : non comptés ; participation dans un autre comité → `otherCommittee` ; lien « même personne » compté ; autre chargé → `FORBIDDEN`.
- [ ] **Step 2: Tests unitaires** — `loyaltyTier` : 0 → null, 1 → 1, 6 → 5, 9 → 7, 14 → 10, 25 → 20 ; libellés ; rendu statique de chaque palier : `aria-label` exact, pas de « NaN », 9 rendus distincts.
- [ ] **Step 3: Implémentation** — badges à côté du nom dans la liste des équipes, la fiche équipe et les inscriptions en attente (chargé et architecte uniquement ; lecture côté navigateur ou lecture légère côté serveur : une seule requête RPC). Jamais sur les pages publiques ni dans les exports.
- [ ] **Step 4: Vérifier** `pnpm test:db`, `pnpm test:unit`, `pnpm typecheck`, `pnpm lint`.
- [ ] **Step 5: Commit** `feat: badges de fidélité`.

### Task 6: Page « Saison » (tableau de bord, doublons, export)

**Files:**
- Create: `src/app/espace/saison/page.tsx`, `src/components/season/SeasonDashboard.tsx`, `src/components/season/DuplicatePairs.tsx`, `src/lib/season/schemas.ts`, `src/lib/season/view.ts`, `src/lib/season/excel.ts`
- Modify: `src/app/espace/page.tsx` (lien « Saison »)
- Test: `tests/unit/season-view.test.ts`, `tests/unit/season-excel.test.ts`

**Interfaces:**
- Consumes : `season_stats`, `season_duplicate_candidates`, `decide_person_pair`, `undo_person_pair`, `season_person_decisions` (Tasks 3–4) ; graphiques `BarChart` de 6b (`src/components/stats/`).
- Produces : `seasonStatsSchema`, `duplicatePairsSchema` ; `seasonView(stats): SeasonView` (textes prêts : pourcentages, « — » pour null) ; `seasonWorkbook(view, { season, scope }): Promise<ExcelJS.Workbook>` (feuilles « Totaux », « Tournois », « Communes », aucune donnée nominative).
- Page serveur : accès (architecte ou rôle de comité), saisons (`seasons`, défaut `is_current`), comités du périmètre ; tout le reste en composant client.

- [ ] **Step 1: Tests unitaires** — `seasonView` : saison vide → message exact ; taux null → « — » ; ligne « à venir » ; `seasonWorkbook` : 3 feuilles, en-têtes, aucune clé `firstName`/`lastName`/`birthDate` ni nom du jeu de test.
- [ ] **Step 2: Implémentation** — sélecteurs saison et périmètre (architecte : « National » + comités ; autres : leurs comités) ; totaux, barres d'âge, affiliations, fidélisation avec la phrase de limite exacte ; tableau des tournois (lien vers l'onglet Statistiques) ; communes ; « Exporter (Excel) » ; section « Personnes en double possible » (paires, deux boutons, liste « Décisions prises » avec annulation) ; erreurs `FORBIDDEN` traduites.
- [ ] **Step 3: Vérifier** `pnpm test:unit`, `pnpm typecheck`, `pnpm lint`, `pnpm build` (`.env.local` mis de côté puis remis).
- [ ] **Step 4: Commit** `feat: page saison, doublons et export`.

### Task 7: Parcours e2e et documentation

**Files:**
- Create: `tests/e2e/season.spec.ts`
- Modify: `docs/deploiement.md` (section « Module 6c »)

- [ ] **Step 1: e2e** — création d'un tournoi : question qualifiant obligatoire ; tournoi « Non » terminé : pas de section qualification ; tournoi qualifiant terminé : « Archivage automatique suspendu… », archivage manuel → statut Archivé, infos en lecture seule ; architecte : liste « Archivage suspendu » et archivage en lot ; deux tournois terminés avec une même personne (dont une écrite avec une faute) : page Saison, paire proposée, « C'est la même personne » → personnes venues à 2 tournois = 1 ; badge « 1 UFOSTREET déjà fait » et badge autre département visibles sur un troisième tournoi d'un autre comité ; export Excel téléchargé ; 390 px sans défilement horizontal sur la page Saison.
- [ ] **Step 2: Documentation** — migrations 2000–2300 dans l'ordre ; extensions activées (`pg_cron`, `unaccent`, `fuzzystrmatch`) et vérifications (`select extname from pg_extension`, tâche cron) ; droits des nouvelles fonctions (anon : aucune) ; rappel : aucun effacement de données programmé (en attente RGPD).
- [ ] **Step 3: Vérifier** `pnpm test:unit`, `pnpm test:db`, `pnpm typecheck`, `pnpm lint`, `pnpm build`, e2e complet (`.env.local` mis de côté puis remis).
- [ ] **Step 4: Commit** `test: parcours saison, archivage et documentation`.
