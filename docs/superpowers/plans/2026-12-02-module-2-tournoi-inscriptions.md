# Module 2 — Création et paramétrage du tournoi, inscriptions : Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Permettre à un·e chargé·e de tournoi de créer et paramétrer un tournoi complet (infos, catégories, ateliers, barèmes, format dont phase finale optionnelle, cartes coachs, départage), d'ouvrir des inscriptions en ligne publiques, de les valider, et de donner au staff un accès sans compte par QR code pour l'accueil et les inscriptions sur place.

**Architecture:** Même socle que le module 1 : Next.js (App Router) + Supabase, sécurité appliquée en base (RLS + fonctions `security definer`), logique métier pure dans `src/domain/`. Les écritures publiques (inscription d'une équipe par un visiteur) et staff (accès par jeton) passent **uniquement** par des RPC qui valident tout côté base. Le staff s'authentifie par une **session anonyme Supabase** rattachée à un jeton d'accès révocable.

**Tech Stack:** existant (Next.js 16, React 19, TypeScript, Tailwind 4, Supabase, zod 4, Vitest, Playwright) + `qrcode` (QR en SVG côté serveur). API Adresse de l'État (Géoplateforme) appelée depuis le navigateur.

**Spec:** `docs/superpowers/specs/2026-11-30-plateforme-tournois-ufostreet-design.md` (§5 accès staff, §7 modèle, §8 barèmes, §10 Module 2, Module 5 « choix du format » ; §11 RGPD ; §14 cartes coachs).

## Global Constraints

- Tout le module 1 s'applique (`docs/superpowers/plans/2026-12-01-module-1-socle.md`, Global Constraints) : interface en français, RLS sur chaque table, `security definer` avec `set search_path = ''`, journal d'audit des actions sensibles, aucune donnée nominative publique.
- **Droits de table explicites [leçon de production]** : les projets Supabase récents n'accordent rien par défaut. Chaque nouvelle table reçoit ses `grant` explicites dans sa migration (même modèle que `20261202000600_explicit_table_grants.sql`), et `tests/db/grants.test.ts` est mis à jour (listes exactes des tables lisibles par `anon` et insérables par `authenticated`).
- Gestion d'un tournoi : l'architecte, ou un `tournament_manager` du **comité du tournoi**. Rien d'autre.
- Données personnelles des joueur·ses (nom, date de naissance, adresse, consentements) et du référent (e-mail, téléphone) : lisibles **uniquement** par l'architecte et les chargés du comité. Jamais par `anon`, jamais par le staff (le staff peut **écrire** une inscription sur place via RPC, pas relire).
- Catégories officielles 2026-2027 : 11-14 ans possiblement mixte (nés 2013-2016), 15-17 ans possiblement mixte (nés 2010-2012), 11-14 ans féminin (nées 2013-2016), 15-17 ans féminin (nées 2010-2012).
- Familles et ateliers au choix libre ; la répartition du livret (annexe A de la spec) est **affichée à titre indicatif** seulement — ni blocage ni avertissement.
- Défauts modifiables : durée de défi 10 min (règlement ≥ 8), ruptures 2 (RDV) / 4 (finale), demi-finales 2 × 6 min, finale 4 périodes, forfait 0 point.
- Phase finale : 8 choix (aucune, finale seule, demi + finale [défaut], quarts + demi + finale, tableau complet, matchs de classement pour tous, poule finale, personnalisé).
- Cartes coachs : option du tournoi (activée par défaut pour UFOSTREET) — seul le réglage est livré ici ; l'effet est au module 4.
- Jeton staff : 32 octets aléatoires (base64url), **seul son hachage SHA-256 est stocké**, validité par défaut jusqu'à la fin du jour du tournoi (23:59 Europe/Paris), révocable.
- API Adresse : `https://data.geopf.fr/geocodage/search?q=<texte>&autocomplete=1&limit=5&index=address` — seul le texte d'adresse saisi est envoyé, jamais le nom.

## Review Focus

1. **Inscription publique hors fenêtre ou en surnombre** : tournoi en brouillon ou clos → refus ; plafond atteint (y compris deux envois simultanés) → l'équipe passe en liste d'attente, jamais au-delà du plafond en « confirmée/en attente de validation » → tests Task 4.
2. **Jeton staff révoqué, expiré ou rejoué** : refusé ; une session staff dont le jeton est révoqué perd ses droits immédiatement ; un staff ne lit jamais `players` ni les contacts du référent → tests Task 5.
3. **Chargé d'un autre comité** qui appelle directement l'API avec l'identifiant d'un tournoi du 54 : refus en lecture des données privées et en écriture → tests Task 3 et 4.
4. **Contrôle d'âge et de genre** aux bornes (1er janvier / 31 décembre de l'année limite, genre absent en catégorie féminine, date de naissance future ou invraisemblable) → tests Task 1.
5. **Double envoi du formulaire** (double clic, rechargement) : une seule équipe créée grâce à une clé d'idempotence → test Task 4.

---

## File Structure

```
supabase/migrations/
  20261203000700_tournaments.sql          # saisons, modèles de catégories, tournois, catégories, ateliers, helpers d'accès
  20261203000710_teams_registrations.sql  # équipes, joueur·ses, RPC d'inscription et de gestion
  20261203000720_staff_access.sql         # jetons staff, accès staff, RPC accueil (sur place, pointage, forfait)
  20261203000730_duplicate_tournament.sql # duplication d'un tournoi
supabase/seed.sql                         # + saison 2026-2027 et ses 4 catégories officielles
src/domain/tournament/
  finals.ts            # FinalsConfig (zod) + défauts + libellés
  settings.ts          # TournamentSettings (zod) : inscriptions, départage, forfait, cartes coachs, ruptures
  status.ts            # statuts et transitions autorisées
  eligibility.ts       # contrôle âge/genre d'un·e joueur·se vs catégorie
  distribution.ts      # répartition indicative du livret (annexe A)
  slug.ts              # slug public
src/domain/address/ban.ts                 # parse la réponse de l'API Adresse
src/domain/staff/token.ts                 # génération + hachage des jetons
src/lib/tournaments/access.ts             # requireTournamentManager(tournamentId)
src/lib/tournaments/errors.ts             # messages français des codes RPC du module
src/lib/qr.ts                             # QR en SVG
src/components/address/AddressInput.tsx  # saisie d'adresse avec suggestions
src/components/registration/TeamForm.tsx # formulaire équipe + joueur·ses (réutilisé public / sur place)
src/app/espace/tournois/page.tsx, nouveau/page.tsx, actions.ts
src/app/espace/tournois/[id]/layout.tsx  # onglets + liste de contrôle
src/app/espace/tournois/[id]/{infos,categories,ateliers,format,inscriptions,equipes,staff}/page.tsx (+ actions.ts)
src/app/t/[slug]/page.tsx, inscription/page.tsx, inscription/actions.ts
src/app/staff/[token]/page.tsx, actions.ts ; src/app/staff/page.tsx, actions.ts
tests/unit/{finals,settings,status,eligibility,distribution,slug,ban,staff-token,tournament-errors}.test.ts
tests/db/{tournaments,registrations,staff-access,duplicate}.test.ts
tests/e2e/tournament-flow.spec.ts
```

---

### Task 1: Domaine du tournoi (pur)

**Files:**
- Create: `src/domain/tournament/{finals,settings,status,eligibility,distribution,slug}.ts`, tests `tests/unit/{finals,settings,status,eligibility,distribution,slug}.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // finals.ts
  export const FINALS_FORMATS = ["none","final","semis","quarters","full_bracket","placement_all","final_pool","custom"] as const;
  export type FinalsFormat = typeof FINALS_FORMATS[number];
  export type FinalsConfig = {
    format: FinalsFormat;
    qualifiers: number | null;      // imposé par le format sauf final_pool / custom (2..64)
    seeding: "ranking" | "draw";
    thirdPlace: boolean;            // pertinent pour semis / quarters
    placementMatches: boolean;      // matchs de classement 5-8 (quarters)
    tieBreak: "sudden_death" | "extra_time" | "preliminary_rank";
  };
  export const finalsConfigSchema: z.ZodType<FinalsConfig>;
  export const DEFAULT_FINALS: FinalsConfig; // { format:"semis", qualifiers:4, seeding:"ranking", thirdPlace:false, placementMatches:false, tieBreak:"sudden_death" }
  export const FINALS_LABELS: Record<FinalsFormat, string>; // libellés FR de la spec Module 5
  export function qualifiersFor(cfg: FinalsConfig, teamCount: number): number; // none→0, final→2, semis→4, quarters→8, full_bracket/placement_all→teamCount, final_pool/custom→cfg.qualifiers ; borné à teamCount

  // settings.ts
  export const TIE_BREAKERS = ["points","goal_difference","goals_for","wins","head_to_head","classic_points","draw"] as const;
  export type TournamentSettings = {
    registration: { online: boolean; closesAt: string | null; maxTeams: number | null; waitlist: boolean;
                    minPlayers: number; maxPlayers: number; requireImageConsent: boolean; requireAffiliation: boolean; requireReferentPhone: boolean };
    defaultDurationMinutes: number; ruptures: number; storyChallenge: boolean;
    coachCards: boolean; forfeitPoints: number; tieBreakers: (typeof TIE_BREAKERS)[number][];
  };
  export const tournamentSettingsSchema: z.ZodType<TournamentSettings>;
  export function defaultSettings(eventType: EventType): TournamentSettings;
  // registration {online:true, closesAt:null, maxTeams:null, waitlist:true, minPlayers:3, maxPlayers:8, requireImageConsent:false, requireAffiliation:false, requireReferentPhone:true}
  // defaultDurationMinutes 10, ruptures 2 (rdv/other) ou 4 (final_departmental/final_regional), storyChallenge true, coachCards true, forfeitPoints 0,
  // tieBreakers ["points","goal_difference","goals_for","draw"]
  export const EVENT_TYPES = ["rdv","final_departmental","final_regional","other"] as const; export type EventType = …;

  // status.ts
  export const TOURNAMENT_STATUSES = ["draft","registration_open","registration_closed","in_progress","finished","archived"] as const;
  export type TournamentStatus = …;
  export function canTransition(from: TournamentStatus, to: TournamentStatus): boolean;
  export const STATUS_LABELS: Record<TournamentStatus, string>;

  // eligibility.ts
  export type GenderRule = "mixed" | "female" | "any";
  export type CategoryRule = { label: string; birthYearMin: number; birthYearMax: number; genderRule: GenderRule };
  export type PlayerFacts = { birthDate: string /* YYYY-MM-DD */; gender: "F" | "M" | "X" | null };
  export type EligibilityIssue = "BIRTH_YEAR_OUT_OF_RANGE" | "GENDER_REQUIRED" | "GENDER_NOT_ALLOWED" | "BIRTH_DATE_INVALID";
  export function checkEligibility(player: PlayerFacts, category: CategoryRule, today: Date): EligibilityIssue[];
  export const ELIGIBILITY_MESSAGES: Record<EligibilityIssue, string>;

  // distribution.ts
  export type FamilyCounts = { classic: number; citizenship: number; urban: number; freestyle: number; rupture: number };
  export function suggestedDistribution(teamCount: number): FamilyCounts | null; // annexe A ; tailles non listées → ligne inférieure la plus proche ; < 6 → null

  // slug.ts
  export function tournamentSlug(name: string, startsOn: string, suffix: string): string; // "rdv-luneville-2027-04-23-ab12"
  ```
- `canTransition` autorise : draft→registration_open, registration_open→registration_closed, registration_closed→registration_open, draft|registration_open|registration_closed→in_progress, in_progress→finished, finished→archived. Tout le reste est faux.

- [ ] **Step 1: Tests** :
  - `finals.test.ts` : `DEFAULT_FINALS.format === "semis"` ; `qualifiersFor({...DEFAULT_FINALS}, 16) === 4` ; `qualifiersFor({format:"quarters",…}, 6) === 6` ; `qualifiersFor({format:"final_pool", qualifiers:6,…}, 16) === 6` ; `final_pool` avec `qualifiers:null` refusé par le schéma ; `FINALS_LABELS.none` contient « classement » ; 8 formats.
  - `settings.test.ts` : `defaultSettings("rdv").ruptures === 2`, `defaultSettings("final_departmental").ruptures === 4` ; `minPlayers > maxPlayers` refusé ; `tieBreakers` vide refusé ; doublon dans `tieBreakers` refusé ; `defaultDurationMinutes: 7` accepté (le règlement est un défaut, pas une contrainte) mais `0` refusé.
  - `status.test.ts` : chaque transition autorisée vraie ; `archived→draft`, `finished→in_progress`, `draft→finished` faux.
  - `eligibility.test.ts` (catégorie 11-14 mixte 2013-2016, féminine 15-17 2010-2012, `today = 2027-04-23`) : né le 2013-01-01 → [] ; né le 2016-12-31 → [] ; né le 2012-12-31 → `BIRTH_YEAR_OUT_OF_RANGE` ; féminine avec `gender:null` → `GENDER_REQUIRED` ; féminine avec `"M"` → `GENDER_NOT_ALLOWED` ; `"2030-01-01"` (futur) → `BIRTH_DATE_INVALID` ; `"2027-02-30"` → `BIRTH_DATE_INVALID` ; catégorie `any` sans genre → [].
  - `distribution.test.ts` : 16 → `{classic:3, citizenship:2, urban:2, freestyle:1, rupture:4}` ; 29 → ligne 26-32 `{5,4,3,1,4}` ; 7 → ligne 6 ; 5 → `null` ; 100 → ligne 60.
  - `slug.test.ts` : `tournamentSlug("RDV Lunéville !", "2027-04-23", "ab12") === "rdv-luneville-2027-04-23-ab12"` ; accents retirés, espaces multiples → un tiret, longueur ≤ 80.
- [ ] **Step 2:** `pnpm test:unit` → FAIL.
- [ ] **Step 3:** Implémenter (zod 4 ; assertions `Equal<z.infer<…>, Type>` comme `src/domain/scoring/rules.ts`).
- [ ] **Step 4:** `pnpm test:unit` → PASS.
- [ ] **Step 5: Commit** `feat(domain): format, réglages, statuts, éligibilité et répartition du tournoi`

---

### Task 2: Domaine adresse et jetons (pur)

**Files:**
- Create: `src/domain/address/ban.ts`, `src/domain/staff/token.ts`, `tests/unit/ban.test.ts`, `tests/unit/staff-token.test.ts`, `tests/fixtures/ban-search.json`

**Interfaces:**
- Produces:
  ```ts
  export type AddressSuggestion = { label: string; streetNumber: string | null; street: string; postalCode: string; city: string; banId: string };
  export function banSearchUrl(text: string): string | null; // null si < 3 caractères utiles ; encode le texte ; paramètres de la Global Constraint
  export function parseBanResponse(json: unknown): AddressSuggestion[]; // features GeoJSON → suggestions ; ignore les entrées incomplètes ; jamais d'exception
  export function generateStaffToken(): string;          // 32 octets aléatoires (crypto.getRandomValues), base64url sans « = »
  export async function hashStaffToken(token: string): Promise<string>; // SHA-256 hex (crypto.subtle) — identique à encode(digest(token,'sha256'),'hex') en SQL
  ```
- [ ] **Step 1: Tests** :
  - `ban.test.ts` : `banSearchUrl("ab")` → null ; `banSearchUrl("13 rue Sainte")` contient `q=13%20rue%20Sainte` et `autocomplete=1&limit=5` ; `parseBanResponse(fixture)` renvoie des suggestions avec `postalCode` "54300" et `city` "Lunéville" ; `parseBanResponse({})`, `parseBanResponse(null)` → `[]` ; une feature sans `postcode` est ignorée ; une feature de type rue sans numéro → `streetNumber: null`. La fixture est un échantillon **fabriqué** au format GeoJSON de l'API (adresse fictive « 1 Rue de l'Exemple, 54300 Lunéville »).
  - `staff-token.test.ts` : longueur 43, alphabet `[A-Za-z0-9_-]`, deux appels différents ; `hashStaffToken("abc")` = `"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"`.
- [ ] **Step 2:** FAIL. **Step 3:** implémenter. **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(domain): suggestions d'adresse et jetons staff`

---

### Task 3: Base — saisons, tournois, catégories, ateliers

**Files:**
- Create: `supabase/migrations/20261203000700_tournaments.sql`, `tests/db/tournaments.test.ts`
- Modify: `supabase/seed.sql`, `tests/db/grants.test.ts`

**Interfaces:**
- Produces (SQL) :
  - `seasons(id uuid pk, label text unique not null, starts_on date not null, ends_on date not null, is_current bool not null default false)` ; index unique partiel « une seule saison courante ».
  - `category_templates(id uuid pk, season_id uuid not null references seasons on delete cascade, code text not null, label text not null, birth_year_min int not null, birth_year_max int not null, gender_rule text not null check (gender_rule in ('mixed','female','any')), sort_order int not null, unique (season_id, code))`. Seed 2026-2027 (01/09/2026 → 31/08/2027, courante) : `u14_mixte` « 11-14 ans (possiblement mixte) » 2013-2016 mixed ; `u17_mixte` « 15-17 ans (possiblement mixte) » 2010-2012 mixed ; `u14_feminin` « 11-14 ans féminin » 2013-2016 female ; `u17_feminin` « 15-17 ans féminin » 2010-2012 female.
  - `tournaments(id uuid pk, committee_id uuid not null references committees, program_id uuid not null references programs, season_id uuid not null references seasons, slug text unique not null check (slug ~ '^[a-z0-9-]{3,80}$'), name text not null check (char_length(name) between 3 and 120), event_type text not null check (event_type in ('rdv','final_departmental','final_regional','other')), starts_on date not null, ends_on date not null check (ends_on >= starts_on), location text not null default '', description text not null default '', status text not null default 'draft' check (status in (…6 statuts…)), settings jsonb not null, finals jsonb not null, created_by uuid references profiles on delete set null default auth.uid(), created_at timestamptz not null default now())`.
  - `tournament_categories(id uuid pk, tournament_id uuid not null references tournaments on delete cascade, label text not null, birth_year_min int, birth_year_max int, gender_rule text not null default 'any' check (…), sort_order int not null default 0, check (birth_year_min is null or birth_year_max is null or birth_year_min <= birth_year_max))`.
  - `workshops(id uuid pk, tournament_id uuid not null references tournaments on delete cascade, activity_id uuid not null references activities, label text not null, location_label text not null default '', educators text not null default '', rule jsonb not null check (rule->>'type' in ('versus','cooperation','winners','ranking','contract')), duration_minutes int not null check (duration_minutes between 1 and 240), sort_order int not null default 0)`.
  - `public.can_manage_tournament(p_tournament_id uuid) returns boolean` (`stable security definer`, `search_path ''`) = architecte ou `has_committee_role(<comité du tournoi>, '{tournament_manager}')`. Exécutable par `authenticated` seulement.
  - Trigger `tournaments_guard` (BEFORE UPDATE) : interdit de changer `committee_id` (sauf architecte) et refuse une transition de `status` non autorisée (même table que `canTransition`, Task 1) → `raise exception 'INVALID_STATUS_TRANSITION'`.
  - Audit : `tournament.created`, `tournament.status_changed` (trigger).
  - RLS :
    - `seasons`, `category_templates` : lecture `anon, authenticated` ; écriture architecte.
    - `tournaments` : lecture `anon` si `status <> 'draft'` ; lecture `authenticated` si `status <> 'draft'` **ou** `can_manage_tournament(id)` ; insert si architecte ou `has_committee_role(committee_id, '{tournament_manager}')` ; update/delete si `can_manage_tournament(id)` (delete seulement en `draft`).
    - `tournament_categories`, `workshops` : lecture comme le tournoi parent ; écriture si `can_manage_tournament(tournament_id)`.
  - Grants explicites (Global Constraint) : `anon` select sur seasons, category_templates, tournaments, tournament_categories, workshops ; `authenticated` select + insert/update/delete sur tournaments, tournament_categories, workshops, select sur seasons/category_templates ; `service_role` tout.
- [ ] **Step 1: Tests** `tests/db/tournaments.test.ts` (fixtures : architecte, chargé 54, chargé 57, sans rôle ; tournoi 54 inséré par le chargé 54 avec `settings`/`finals` JSON minimaux) :
  - le chargé 54 crée un tournoi du 54 → OK, `created_by` = lui, une ligne d'audit `tournament.created` ; pour le 57 → refus (`expectDenied`).
  - le chargé 57 ne voit pas le tournoi 54 en brouillon ; `anon` non plus ; après `status = 'registration_open'` (par le chargé 54), `anon` et le chargé 57 le voient.
  - le chargé 57 ne peut ni modifier le tournoi 54, ni y ajouter une catégorie ou un atelier (`expectDenied` ou 0 ligne).
  - transition `draft → finished` → `INVALID_STATUS_TRANSITION` ; `draft → registration_open` → OK + audit `tournament.status_changed`.
  - changer `committee_id` par le chargé 54 → refus.
  - la saison 2026-2027 est courante et a 4 modèles de catégories, `u17_feminin` = 2010-2012 `female`.
  - `tests/db/grants.test.ts` : listes mises à jour (anon lisibles : + category_templates, seasons, tournament_categories, tournaments, workshops ; authenticated insert : + tournament_categories, tournaments, workshops).
- [ ] **Step 2:** `pnpm test:db` → FAIL. **Step 3:** migration + seed. **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(db): tournois, catégories, ateliers et saisons`

---

### Task 4: Base — équipes, joueur·ses, inscriptions

**Files:**
- Create: `supabase/migrations/20261203000710_teams_registrations.sql`, `tests/db/registrations.test.ts`
- Modify: `tests/db/grants.test.ts`

**Interfaces:**
- Consumes: `can_manage_tournament` (Task 3).
- Produces (SQL) :
  - `teams(id uuid pk, tournament_id uuid not null references tournaments on delete cascade, category_id uuid not null references tournament_categories on delete restrict, number int, name text not null check (char_length(name) between 2 and 60), organization text not null default '', priority_area text not null default 'unknown' check (priority_area in ('qpv','zrr','none','unknown')), referent_name text not null, referent_email text not null, referent_phone text, status text not null default 'pending' check (status in ('pending','confirmed','waitlisted','rejected','present','forfeit')), registered_via text not null check (registered_via in ('online','onsite')), bonus_points int not null default 0 check (bonus_points between 0 and 100), idempotency_key uuid unique, created_at timestamptz not null default now(), unique (tournament_id, number), unique (tournament_id, lower(name)))`.
  - `players(id uuid pk, team_id uuid not null references teams on delete cascade, last_name text not null, first_name text not null, birth_date date not null, gender text check (gender in ('F','M','X')), street_number text, street text not null, postal_code text not null check (postal_code ~ '^[0-9]{5}$'), city text not null, ban_id text, parental_consent boolean not null, image_consent boolean not null, affiliation text not null default 'none' check (affiliation in ('licence','ufopass','none')), licence_number text, eligibility_waiver text, created_at timestamptz not null default now())`.
  - Vue **publique** `public.public_teams` (`security_invoker = false`, propriétaire postgres) : `id, tournament_id, category_id, number, name, status` pour les tournois non brouillons et statuts `confirmed|present|forfeit` — jamais de contact ni de joueur. Grant select à `anon, authenticated`.
  - `teams` et `players` : **aucun** droit `anon` ; `authenticated` lecture/écriture filtrées par `can_manage_tournament(tournament_id)` (players via la table teams) ; pas d'insert direct pour les autres.
  - RPC (P0001 + message = code) :
    - `submit_team_registration(p_tournament_slug text, p_idempotency_key uuid, p_team jsonb, p_players jsonb) returns jsonb` — exécutable par `anon, authenticated`. Vérifie : tournoi trouvé et `status = 'registration_open'` et `settings.registration.online` et (`closesAt` null ou futur) sinon `REGISTRATION_CLOSED` ; catégorie appartenant au tournoi sinon `CATEGORY_NOT_FOUND` ; nombre de joueur·ses dans [minPlayers, maxPlayers] sinon `PLAYER_COUNT` ; chaque joueur·se : champs obligatoires, `parental_consent = true` si mineur·e à la date de début du tournoi sinon `PARENTAL_CONSENT_REQUIRED`, `image_consent` requis si réglage sinon `IMAGE_CONSENT_REQUIRED`, code postal 5 chiffres sinon `INVALID_PLAYER` ; nom d'équipe déjà pris → `TEAM_NAME_TAKEN`. Verrouille la ligne du tournoi (`for update`) puis compte les équipes `pending|confirmed|present` ; si `maxTeams` atteint : `waitlist` → statut `waitlisted`, sinon `REGISTRATION_FULL`. Même `p_idempotency_key` déjà utilisé → renvoie le résultat existant sans rien créer. Renvoie `{ "team_id", "status", "reference" }` (`reference` = 8 premiers caractères de l'id, majuscules). Audit `team.registered`.
    - `set_team_status(p_team_id uuid, p_status text, p_note text default null)` — `can_manage_tournament` requis sinon `FORBIDDEN`. Passage à `confirmed` attribue `number` = max+1 dans le tournoi si nul. Audit `team.status_changed`.
    - `promote_waitlist(p_tournament_id uuid) returns int` — confirme les `waitlisted` les plus anciennes dans la limite des places ; renvoie le nombre promu.
    - `waive_eligibility(p_player_id uuid, p_reason text)` — chargé seulement ; `p_reason` 3..300 caractères ; audit `player.eligibility_waived`.
- [ ] **Step 1: Tests** `tests/db/registrations.test.ts` :
  - `anon` soumet une inscription valide sur un tournoi ouvert → `status = 'pending'`, 1 équipe, N joueur·ses, audit `team.registered`.
  - même `idempotency_key` resoumis → même `team_id`, toujours une seule équipe.
  - tournoi en `draft` → `REGISTRATION_CLOSED` ; `closesAt` passé → `REGISTRATION_CLOSED`.
  - `maxTeams = 2` : deux inscriptions → `pending` ; troisième → `waitlisted` ; avec `waitlist:false` → `REGISTRATION_FULL`.
  - deux transactions concurrentes pour la dernière place (même schéma que les tests de verrou du module 1 avec `waitForLockWait`) → une seule `pending`, l'autre `waitlisted`.
  - mineur·e sans autorisation parentale → `PARENTAL_CONSENT_REQUIRED` ; code postal « 5430 » → `INVALID_PLAYER` ; 2 joueur·ses avec `minPlayers = 3` → `PLAYER_COUNT`.
  - `anon` : `select * from teams` / `players` → `expectDenied` ; `select * from public_teams` → ne contient que les équipes confirmées, sans colonne de contact.
  - chargé 57 : ne lit pas les équipes du tournoi 54 ; `set_team_status` sur une équipe du 54 → `FORBIDDEN`.
  - chargé 54 confirme deux équipes → numéros 1 et 2 ; `promote_waitlist` confirme dans la limite.
  - `waive_eligibility` avec raison de 2 caractères → `INVALID_REASON`.
  - `grants.test.ts` mis à jour (teams, players : pas d'anon).
- [ ] **Step 2:** FAIL. **Step 3:** migration. **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(db): équipes, joueur·ses et inscriptions par RPC`

---

### Task 5: Base — accès staff sans compte et accueil

**Files:**
- Create: `supabase/migrations/20261203000720_staff_access.sql`, `tests/db/staff-access.test.ts`

**Interfaces:**
- Consumes: `can_manage_tournament`, `teams`, `players` (Tasks 3-4) ; empreinte SHA-256 hex identique à `hashStaffToken` (Task 2) — utiliser `encode(extensions.digest(p_token, 'sha256'), 'hex')` sur Supabase ; dans le stub de test, créer l'extension `pgcrypto` dans un schéma `extensions` si absente (modifier `supabase/test-support/auth-stub.sql`).
- Produces (SQL) :
  - `staff_tokens(id uuid pk, tournament_id uuid not null references tournaments on delete cascade, token_hash text unique not null, label text not null, staff_role text not null check (staff_role in ('scorer','scorekeeper','reception')), workshop_ids uuid[] not null default '{}', expires_at timestamptz not null, revoked_at timestamptz, created_by uuid references profiles on delete set null default auth.uid(), created_at timestamptz not null default now())`.
  - `staff_grants(id uuid pk, token_id uuid not null references staff_tokens on delete cascade, user_id uuid not null references auth.users on delete cascade, display_name text not null check (char_length(display_name) between 1 and 40), created_at timestamptz not null default now(), unique (token_id, user_id))`.
  - `public.is_tournament_staff(p_tournament_id uuid, p_roles text[]) returns boolean` — vrai si une `staff_grants` de `auth.uid()` pointe un jeton de ce tournoi, d'un de ces rôles, **non révoqué et non expiré** (évalué à chaque appel : la révocation est immédiate).
  - RLS : `staff_tokens` lisible/écrit par `can_manage_tournament` uniquement (jamais le hachage en clair ailleurs) ; `staff_grants` lisible par le chargé et par l'utilisateur concerné.
  - RPC :
    - `create_staff_token(p_tournament_id uuid, p_token_hash text, p_label text, p_role text, p_workshop_ids uuid[], p_expires_at timestamptz) returns uuid` — chargé ; ateliers appartenant au tournoi sinon `INVALID_WORKSHOP` ; expiration future et ≤ fin du tournoi + 1 jour sinon `INVALID_EXPIRY`. Audit `staff_token.created` (sans le hachage).
    - `revoke_staff_token(p_token_id uuid)` — chargé ; audit `staff_token.revoked`.
    - `redeem_staff_token(p_token text, p_display_name text) returns jsonb` — exécutable par `authenticated` ; exige `auth.jwt()->>'is_anonymous' = 'true'` sinon `ANONYMOUS_SESSION_REQUIRED` ; jeton inconnu, révoqué ou expiré → `INVALID_TOKEN` (même code dans les trois cas) ; crée/maintient la `staff_grants` ; renvoie `{ tournament_id, tournament_name, staff_role, workshop_ids }`.
    - `staff_context() returns jsonb` — pour la session courante : tournoi(s) et rôle actifs, ou `null`.
    - `add_onsite_team(p_tournament_id uuid, p_idempotency_key uuid, p_team jsonb, p_players jsonb) returns jsonb` — chargé **ou** staff `reception` ; mêmes validations que `submit_team_registration` **sauf** la fenêtre d'inscription en ligne (autorisé jusqu'à `in_progress` inclus) ; statut direct `present`, `registered_via = 'onsite'`, numéro attribué. Réutiliser une fonction interne commune de validation (pas de copie de logique).
    - `check_in_team(p_team_id uuid)` (→ `present`) et `mark_forfeit(p_team_id uuid)` (→ `forfeit`) — chargé ou staff `reception` du tournoi de l'équipe.
    - `staff_team_list(p_tournament_id uuid) returns table(id uuid, number int, name text, category_label text, status text, player_count int)` — staff `reception` ou chargé : **aucune** donnée personnelle.
- [ ] **Step 1: Tests** `tests/db/staff-access.test.ts` :
  - le chargé crée un jeton `reception` (hachage de `"jeton-test"`) ; un utilisateur **anonyme** l'échange avec « Samir » → contexte renvoyé, `is_tournament_staff(t, '{reception}')` vrai.
  - un utilisateur non anonyme qui l'échange → `ANONYMOUS_SESSION_REQUIRED`.
  - jeton inconnu / révoqué / expiré (via superuser `update … expires_at = now() - interval '1 minute'`) → `INVALID_TOKEN`.
  - après `revoke_staff_token`, la session staff déjà ouverte : `check_in_team` → `FORBIDDEN`.
  - staff `reception` : `select * from players` et `select referent_email from teams` → refus ; `staff_team_list` → ok, sans colonne personnelle ; `add_onsite_team` → équipe `present` avec numéro ; `check_in_team`, `mark_forfeit` → ok.
  - staff `scorer` : `add_onsite_team` → `FORBIDDEN`.
  - staff d'un tournoi A n'agit pas sur une équipe du tournoi B → `FORBIDDEN`.
  - chargé 57 : `create_staff_token` sur le tournoi 54 → `FORBIDDEN`.
  - `grants.test.ts` mis à jour.
- [ ] **Step 2:** FAIL. **Step 3:** migration (+ stub pgcrypto). **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(db): accès staff par jeton et accueil sur place`

---

### Task 6: Base — duplication d'un tournoi

**Files:**
- Create: `supabase/migrations/20261203000730_duplicate_tournament.sql`, `tests/db/duplicate.test.ts`

**Interfaces:**
- Produces: `duplicate_tournament(p_source_id uuid, p_name text, p_starts_on date, p_ends_on date, p_slug text) returns uuid` — chargé du comité source ; copie `settings`, `finals`, `event_type`, `location`, `description`, catégories et ateliers ; **ni équipes, ni joueur·ses, ni jetons** ; statut `draft` ; saison = saison courante. Audit `tournament.duplicated` (source + copie).
- [ ] **Step 1: Tests** : la copie a les mêmes catégories et ateliers (labels, règles, durées), 0 équipe, statut `draft` ; chargé 57 → `FORBIDDEN` ; slug déjà pris → `SLUG_TAKEN`.
- [ ] **Step 2:** FAIL. **Step 3:** migration. **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(db): duplication d'un tournoi`

---

### Task 7: Espace chargé — liste, création, cadre du tournoi

**Files:**
- Create: `src/lib/tournaments/access.ts`, `src/lib/tournaments/errors.ts`, `tests/unit/tournament-errors.test.ts`, `src/app/espace/tournois/page.tsx`, `src/app/espace/tournois/nouveau/page.tsx`, `src/app/espace/tournois/actions.ts`, `src/app/espace/tournois/[id]/layout.tsx`, `src/app/espace/tournois/[id]/infos/page.tsx`, `src/app/espace/tournois/[id]/actions.ts`
- Modify: `src/app/espace/page.tsx` (lien « Mes tournois » vers la liste), `src/lib/admin/forms.ts` ou nouveau `src/lib/tournaments/forms.ts` (schémas zod des formulaires)

**Interfaces:**
- Consumes: Task 1 (`defaultSettings`, `DEFAULT_FINALS`, `tournamentSlug`, `STATUS_LABELS`, `canTransition`), Task 3 (tables, `can_manage_tournament`), Task 6 (`duplicate_tournament`).
- Produces:
  - `requireTournamentManager(tournamentId: string): Promise<{ user: SessionUser; tournament: TournamentRow }>` — redirige vers `/connexion` si non connecté, `notFound()` si le tournoi n'existe pas ou n'est pas gérable (lecture via le client de session : la RLS fait foi).
  - `type TournamentRow = { id; committee_id; program_id; season_id; slug; name; event_type; starts_on; ends_on; location; description; status; settings: TournamentSettings; finals: FinalsConfig }` (parse `settings`/`finals` avec les schémas de Task 1, repli sur les défauts si invalides).
  - `tournamentErrorMessage(code: string): string` — FR pour tous les codes des Tasks 3-6 (`REGISTRATION_CLOSED` « Les inscriptions sont fermées pour ce tournoi. », `REGISTRATION_FULL` « Le tournoi est complet. », `TEAM_NAME_TAKEN` « Ce nom d'équipe est déjà pris dans ce tournoi. », `PLAYER_COUNT`, `PARENTAL_CONSENT_REQUIRED`, `IMAGE_CONSENT_REQUIRED`, `INVALID_PLAYER`, `CATEGORY_NOT_FOUND`, `INVALID_TOKEN` « Ce lien d'accès n'est plus valable. Demandez-en un nouveau à l'organisateur. », `ANONYMOUS_SESSION_REQUIRED`, `INVALID_WORKSHOP`, `INVALID_EXPIRY`, `INVALID_STATUS_TRANSITION`, `SLUG_TAKEN`, `INVALID_REASON`, `FORBIDDEN`), défaut générique ; `Object.hasOwn`.
- Écrans :
  - `/espace/tournois` : liste des tournois gérables (nom, dates, lieu, statut, nombre d'équipes) + « Créer un tournoi » + « Dupliquer » par ligne (formulaire : nouveau nom, dates).
  - `/espace/tournois/nouveau` : comité (si plusieurs), nom, type d'événement, dates, lieu → crée en `draft` avec `defaultSettings(type)` et `DEFAULT_FINALS`, slug via `tournamentSlug(nom, date, 4 caractères aléatoires)`, programme `ufostreet`, saison courante → redirige vers `/espace/tournois/[id]/infos`.
  - Layout `[id]` : en-tête (nom, statut), onglets **Infos · Catégories · Ateliers · Format · Inscriptions · Équipes · Staff**, et une **liste de contrôle** (au moins une catégorie, au moins un atelier, format choisi, inscriptions paramétrées) affichant ✓/à faire.
  - Onglet Infos : modifier nom, dates, lieu, description, type ; changer le statut via des boutons qui ne proposent que les transitions de `canTransition` ; lien public `/t/[slug]` + QR (Task 9 fournit `qrSvg`, ici simple lien si Task 9 pas encore là — ordre : Task 9 après, donc lien seul ici).
- [ ] **Step 1: Tests** `tests/unit/tournament-errors.test.ts` (textes exacts ci-dessus, `toString` → défaut) et tests des schémas de formulaires (nom trop court, `ends_on < starts_on` refusé).
- [ ] **Step 2:** FAIL. **Step 3:** implémenter. **Step 4:** `pnpm lint && pnpm typecheck && pnpm test:unit && pnpm build` → PASS.
- [ ] **Step 5: Commit** `feat: espace chargé — création, duplication et cadre du tournoi`

---

### Task 8: Onglets Catégories et Ateliers

**Files:**
- Create: `src/app/espace/tournois/[id]/categories/page.tsx`, `src/app/espace/tournois/[id]/ateliers/page.tsx`, actions associées
- Modify: `src/lib/tournaments/forms.ts`, `tests/unit/` (schémas)

**Interfaces:**
- Consumes: Task 1 (`suggestedDistribution`), Task 3 (tables), module 1 (`RuleFields`, `parseScoringRule`, `activities` : officielles + celles du comité).
- Écrans :
  - Catégories : cases à cocher des 4 modèles de la saison (crée/supprime la `tournament_categories` correspondante en copiant libellé, années, règle de genre) + ajout d'une catégorie libre (libellé, années optionnelles, règle de genre) ; suppression refusée s'il y a des équipes (message clair).
  - Ateliers : catalogue groupé par famille (officiel + personnalisées du comité), bouton « Ajouter » → atelier pré-rempli (libellé = nom de l'activité, règle = règle par défaut de l'activité, durée = `settings.defaultDurationMinutes`) ; édition du libellé, terrain, éducateur·rices, durée, barème (`RuleFields`) ; réordonner (monter/descendre) ; « Créer une activité personnalisée » (insert `activities` avec `committee_id` du tournoi, puis ajout). Encadré **« Répartition indicative du livret »** pour le nombre d'équipes attendu (`settings.registration.maxTeams` ou saisie) avec les compteurs actuels par famille — texte neutre, pas d'alerte.
- [ ] **Step 1: Tests** : schéma d'atelier (durée 1..240, libellé 1..80, règle valide) ; schéma de catégorie libre (années inversées refusées).
- [ ] **Step 2:** FAIL. **Step 3:** implémenter. **Step 4:** checks + build → PASS.
- [ ] **Step 5: Commit** `feat: catégories et ateliers du tournoi`

---

### Task 9: Onglets Format, Inscriptions ; lien public et QR

**Files:**
- Create: `src/lib/qr.ts`, `tests/unit/qr.test.ts`, `src/app/espace/tournois/[id]/format/page.tsx`, `src/app/espace/tournois/[id]/inscriptions/page.tsx`, actions associées
- Modify: `package.json` (+ `qrcode`, `@types/qrcode`), onglet Infos (QR du lien public)

**Interfaces:**
- Consumes: Task 1 (`finalsConfigSchema`, `FINALS_LABELS`, `qualifiersFor`, `tournamentSettingsSchema`, `TIE_BREAKERS`).
- Produces: `qrSvg(url: string): Promise<string>` (SVG, marge 1, correction « M ») ; URL publique = `appBaseUrl(process.env) + "/t/" + slug`.
- Écrans :
  - Format : question **« Y aura-t-il une phase finale ? »** avec les 8 choix (libellés `FINALS_LABELS`), puis réglages communs selon le choix (qualifiés si `final_pool`/`custom`, appariements, petite finale, matchs de classement, départage) ; nombre de ruptures ; défi 11 Story oui/non ; **cartes coachs** oui/non avec rappel des 3 cartes (texte de la spec §14) ; ordre de **départage** (liste réordonnable des `TIE_BREAKERS` en FR) ; points de forfait ; durée par défaut des défis.
  - Inscriptions : en ligne oui/non, date de clôture, plafond d'équipes, liste d'attente, min/max joueur·ses, exigences (droit à l'image, affiliation, téléphone du référent) ; lien public + **QR** (affichage + téléchargement SVG) ; compteurs (en attente, confirmées, liste d'attente).
  - Toutes les sauvegardes passent par `tournamentSettingsSchema` / `finalsConfigSchema` côté serveur.
- [ ] **Step 1: Tests** : `qrSvg("https://exemple.test/t/abc")` commence par `<svg` et contient `viewBox` ; parsing des formulaires Format/Inscriptions (valeurs FR des cases → booléens, ordre de départage sans doublon).
- [ ] **Step 2:** FAIL. **Step 3:** implémenter. **Step 4:** checks + build → PASS.
- [ ] **Step 5: Commit** `feat: format du tournoi, réglages d'inscription, lien public et QR`

---

### Task 10: Pages publiques et formulaire d'inscription

**Files:**
- Create: `src/components/address/AddressInput.tsx`, `src/components/registration/TeamForm.tsx`, `src/app/t/[slug]/page.tsx`, `src/app/t/[slug]/inscription/page.tsx`, `src/app/t/[slug]/inscription/actions.ts`, `src/lib/registration/forms.ts`, `tests/unit/registration-forms.test.ts`

**Interfaces:**
- Consumes: Task 1 (`checkEligibility`, `ELIGIBILITY_MESSAGES`), Task 2 (`banSearchUrl`, `parseBanResponse`), Task 4 (`submit_team_registration`, `public_teams`), Task 7 (`tournamentErrorMessage`).
- Produces:
  - `registrationFormSchema` (zod) : équipe (nom, catégorie, structure, quartier prioritaire, référent nom/e-mail/téléphone selon réglage) + `players[]` (nom, prénom, date de naissance, genre, numéro, voie, code postal, ville, banId optionnel, autorisation parentale, droit à l'image, affiliation, n° de licence si `licence`) + `website` (champ piège, doit être vide) + `idempotencyKey` (uuid généré au chargement du formulaire).
  - `TeamForm` (client) : ajout/suppression de joueur·ses entre min et max ; avertissements d'éligibilité **en direct** (non bloquants) ; `AddressInput` sur chaque joueur·se.
  - `AddressInput` (client) : appelle l'URL de `banSearchUrl` après 300 ms sans frappe, affiche ≤ 5 suggestions (clavier ↑/↓/Entrée, lecteur d'écran `role="listbox"`), remplit numéro/voie/code postal/ville ; en cas d'erreur réseau, la saisie libre reste possible ; aucune autre donnée n'est envoyée.
- Écrans :
  - `/t/[slug]` : nom, dates, lieu, description, catégories, nombre d'équipes inscrites (via `public_teams`), bouton « Inscrire une équipe » si ouvert ; 404 français si brouillon ou inconnu.
  - `/t/[slug]/inscription` : formulaire ; à l'envoi → RPC ; succès : page de confirmation avec la **référence** et le statut (« en attente de validation » ou « liste d'attente ») ; erreurs : message `tournamentErrorMessage`, saisie conservée.
  - Texte d'information RGPD sous le formulaire (finalité, accès limité à l'organisateur, durée de conservation 12 mois).
- [ ] **Step 1: Tests** `registration-forms.test.ts` : champ piège rempli → rejet ; licence sans numéro → rejet ; code postal « 5430 » → rejet ; nombre de joueur·ses hors bornes → rejet ; formulaire valide → objet `p_team` / `p_players` au format attendu par la RPC (clés snake_case exactes).
- [ ] **Step 2:** FAIL. **Step 3:** implémenter. **Step 4:** checks + build → PASS.
- [ ] **Step 5: Commit** `feat: page publique du tournoi et inscription en ligne`

---

### Task 11: Onglet Équipes (validation et suivi)

**Files:**
- Create: `src/app/espace/tournois/[id]/equipes/page.tsx`, `src/app/espace/tournois/[id]/equipes/[teamId]/page.tsx`, actions associées

**Interfaces:**
- Consumes: Task 1 (`checkEligibility`), Task 4 (`set_team_status`, `promote_waitlist`, `waive_eligibility`, tables), Task 10 (`TeamForm` pour l'ajout manuel par le chargé via `add_onsite_team`).
- Écrans :
  - Liste filtrable par catégorie et statut : numéro, nom, catégorie, structure, nombre de joueur·ses, **pastille d'avertissement** si un·e joueur·se a un problème d'éligibilité non levé, statut ; actions Confirmer / Refuser / Mettre en liste d'attente / Forfait ; « Promouvoir la liste d'attente ».
  - Fiche équipe : contacts du référent, joueur·ses (toutes les données, visibles du chargé seulement), avertissements d'éligibilité avec « Lever l'avertissement » (motif obligatoire) ; points de bonus (0..100) ; modification des champs de l'équipe.
  - Bouton « Ajouter une équipe » (inscription manuelle par le chargé).
- [ ] **Step 1: Tests** : fonction pure `teamWarnings(players, category, today)` (dans `src/lib/tournaments/teams.ts`) — renvoie les problèmes non levés, ignore ceux avec `eligibility_waiver`.
- [ ] **Step 2:** FAIL. **Step 3:** implémenter. **Step 4:** checks + build → PASS.
- [ ] **Step 5: Commit** `feat: validation et suivi des équipes`

---

### Task 12: Staff — jetons, QR, accès sans compte, accueil

**Files:**
- Create: `src/app/espace/tournois/[id]/staff/page.tsx` (+ actions), `src/app/staff/[token]/page.tsx`, `src/app/staff/[token]/actions.ts`, `src/app/staff/page.tsx`, `src/app/staff/actions.ts`

**Interfaces:**
- Consumes: Task 2 (`generateStaffToken`, `hashStaffToken`), Task 5 (RPC staff), Task 9 (`qrSvg`), Task 10 (`TeamForm`).
- Écrans :
  - Onglet Staff (chargé) : créer un accès (libellé, rôle : « Saisie des scores », « Table de marque », « Accueil / inscriptions sur place », ateliers concernés, expiration par défaut = fin du jour du tournoi 23:59 Europe/Paris) → le jeton en clair n'est affiché **qu'une fois**, avec son QR et un bouton « Copier le lien » (`/staff/<jeton>`) ; liste des accès (libellé, rôle, expiration, nombre de personnes connectées, prénoms) ; « Révoquer ».
  - `/staff/[token]` : demande le prénom → action serveur : `signInAnonymously()` puis `redeem_staff_token` → redirige vers `/staff` ; jeton invalide → message `INVALID_TOKEN`. Le jeton n'est jamais journalisé ni placé dans un cookie en clair (le lien d'origine peut être remplacé dans l'historique par `/staff`).
  - `/staff` : via `staff_context()` ; rôle `reception` → liste `staff_team_list` (recherche par nom/numéro), boutons **Présente** / **Forfait**, « Inscrire une équipe sur place » (`TeamForm` → `add_onsite_team`) ; rôles `scorer`/`scorekeeper` → écran d'attente « La saisie des scores arrive bientôt » (module 4) ; accès révoqué ou expiré → message et lien vers l'accueil.
  - `getSessionUser` (module 1) continue d'ignorer les sessions anonymes : le staff n'a jamais accès à `/espace` ni `/admin`.
- [ ] **Step 1: Tests** : fonction pure `defaultStaffExpiry(endsOn: string): Date` (23:59:59 Europe/Paris du jour `endsOn`, y compris passage à l'heure d'été — fin mars) dans `src/lib/tournaments/staff.ts`.
- [ ] **Step 2:** FAIL. **Step 3:** implémenter. **Step 4:** checks + build → PASS.
- [ ] **Step 5: Commit** `feat: accès staff sans compte par QR code et accueil sur place`

---

### Task 13: Parcours bout-en-bout

**Files:**
- Create: `tests/e2e/tournament-flow.spec.ts`
- Modify: `scripts/e2e-setup.ts` (crée un chargé du comité 54 confirmé `charge54@test.local`), `tests/e2e/helpers.ts` (remise à zéro : supprime les tournois de test par slug préfixé `e2e-`)

- [ ] **Step 1: Test** `tournament-flow.spec.ts` (rejouable, `retries: 0`) :
  1. le chargé 54 crée « E2E RDV Lunéville » (slug forcé `e2e-…`), coche « 11-14 ans (possiblement mixte) », ajoute les ateliers Foot à 5 et Basket 3c3, laisse le format par défaut, plafond 8, ouvre les inscriptions ;
  2. un visiteur (contexte neuf) ouvre `/t/<slug>`, inscrit « Les Comètes » avec 3 joueur·ses (adresse saisie librement, sans dépendre de l'API Adresse), voit la confirmation avec une référence ;
  3. le chargé confirme l'équipe → numéro 1 ;
  4. le chargé crée un accès « Accueil », récupère le lien ; un autre contexte ouvre le lien, saisit « Samir », pointe « Les Comètes » présente, inscrit sur place « Les Lynx » (3 joueur·ses) ;
  5. le chargé révoque l'accès ; le contexte staff recharge `/staff` → message d'accès révoqué.
  - Mobile (Pixel 7) : `/t/<slug>/inscription` sans défilement horizontal.
- [ ] **Step 2:** exécuter sur Supabase local (comme au module 1) → PASS ; `pnpm test:unit && pnpm test:db` → PASS.
- [ ] **Step 3: Commit** `test(e2e): parcours tournoi, inscription et staff`

---

### Task 14: Migrations en production

- [ ] **Step 1:** Appliquer `20261203000700` à `20261203000750` (740 : limitation des inscriptions ; 750 : saison 2026-2027 et catégories) sur le projet Supabase de production (API de gestion, comme au module 1), enregistrer les versions dans `supabase_migrations.schema_migrations`, vérifier : 4 modèles de catégories, droits de table conformes à `grants.test.ts` (requête `has_table_privilege`).
- [ ] **Step 2:** Mettre à jour `docs/deploiement.md` (section « Mises à jour de la base ») : comment appliquer une nouvelle migration (`pnpm supabase db push` ou éditeur SQL), rappel des grants explicites.
- [ ] **Step 3: Commit** `docs: mise à jour de la base pour le module 2`

---

## Hors de ce plan

Rotations, planning, plan du site et documents PDF (module 3) ; saisie des scores, classement en direct, écran géant, chronomètre et effet des cartes coachs (module 4) ; déroulé de la phase finale (module 5) ; statistiques, exports, archivage et radar (module 6) ; e-mails aux référents (dès que Resend est actif : accusé d'inscription et décision — à ajouter alors).
