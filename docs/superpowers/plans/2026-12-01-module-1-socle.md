# Module 1 — Socle : Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Livrer le socle de la plateforme : application Next.js, base Supabase avec sécurité en base (RLS), comptes, rôles à périmètre, demande d'accès « chargé·e de tournoi » validée par l'architecte, administration architecte (comités, dispositifs/thèmes, catalogue d'activités et barèmes, paramètres), thème dynamique par dispositif.

**Architecture:** Une seule application Next.js (App Router, TypeScript) parle à Supabase (PostgreSQL + Auth + Storage). Toute règle d'accès est appliquée **dans la base** (RLS + fonctions `security definer`) ; l'interface n'est jamais la seule barrière. La logique métier pure (barèmes, thèmes) vit dans `src/domain/`, sans dépendance à Next ni Supabase, pour rester portable vers un futur hébergement ufolep.org. Les tests base de données tournent sur un PostgreSQL 16 local avec un « stub » du schéma `auth` de Supabase (pas besoin de Docker) ; les tests bout-en-bout tournent dans la CI avec `supabase start`.

**Tech Stack:** Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, Supabase (`@supabase/supabase-js` 2.x, `@supabase/ssr`), zod 4, Vitest, `pg` (tests DB), Playwright (E2E), Resend (e-mails, offre gratuite), PostgreSQL 16, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-11-30-plateforme-tournois-ufostreet-design.md` (§5, §6, §7, §8, §10 Module 1, §11, §12)

## Global Constraints

- Interface entièrement en **français**, écriture inclusive cohérente (« chargé·e de tournoi », « animateur·rice »). Identifiants de code, tables et colonnes en anglais.
- Toute règle d'accès est appliquée en base (RLS activée sur **chaque** table du schéma `public`) ; aucune table sans politique.
- Fonctions `security definer` : toujours `set search_path = ''` et noms qualifiés (`public.x`, `auth.uid()`).
- Rôles : `architect` (plateforme), `committee_manager` (comité, **désactivé en V1** via `platform_settings.committee_managers_enabled = false`), `tournament_manager` (comité), `staff` (tournoi — colonne prévue, utilisée au module 2).
- Le chargé de tournoi **ne modifie jamais** les couleurs : seuls les architectes écrivent dans `programs`.
- Couleurs de thème : hexadécimal `#RRGGBB` uniquement.
- Fréquence de rafraîchissement public par défaut : **10 s** (`public_refresh_seconds`, bornes 3–120), modifiable par l'architecte sans redéploiement.
- Barèmes par défaut UFOSTREET (livret) : affrontement V=4/N=2/D=2 ; coopération réussite 4 / échec 2 ; rupture gagnant(s) 3 / autres 0 ; rupture Talent 6/4/3 puis 2 ; 11 Story contrat 6 / 0.
- Durée de défi par défaut : 10 min, minimum réglementaire 8 min.
- Données hébergées en UE (projet Supabase région `eu-central-1` ou `eu-west-3`).
- Aucune donnée nominative sur une page publique.
- Toute action sensible (attribution/retrait de rôle, décision de demande, modification de dispositif) écrit une ligne dans `audit_log`.

## Review Focus

1. **Auto-élévation de droits via l'API directe** : un utilisateur connecté qui appelle `insert into role_assignments` ou `update access_requests set status='approved'` depuis le client JS doit être refusé → tests Task 4 et Task 5.
2. **Verrouillage de la plateforme** : retirer le rôle du dernier architecte doit être refusé (sinon plus personne ne peut administrer) → test Task 5.
3. **Double traitement d'une demande** : décider une demande déjà décidée (double clic, deux architectes) doit échouer sans créer de second rôle → test Task 5.
4. **Demande d'accès sans e-mail confirmé ou en doublon** : refusée ; une seule demande `pending` par utilisateur ; une personne déjà chargée du comité ne peut pas redemander → tests Task 5.
5. **Thème invalide** (couleur non hex, texte illisible sur la couleur primaire) : rejeté à l'enregistrement par la validation de domaine → test Task 7.

---

## File Structure

```
package.json, tsconfig.json, next.config.ts, vitest.config.ts, playwright.config.ts, .env.example
.github/workflows/ci.yml
proxy.ts                                  # rafraîchissement de session Supabase (convention Next 16)
supabase/
  config.toml                             # généré par `supabase init`
  migrations/
    20261201000100_core_schema.sql        # enums, programs, committees, profiles, role_assignments, platform_settings, audit_log
    20261201000200_access_helpers_rls.sql # fonctions d'accès + politiques RLS du cœur
    20261201000300_access_requests.sql    # demandes d'accès + RPC de décision + gestion des rôles
    20261201000400_activity_catalogue.sql # familles, activités, barèmes
    20261201000500_storage.sql            # bucket logos (gardé si schéma storage présent)
  seed.sql                                # dispositif UFOSTREET provisoire, comités, catalogue officiel
  test-support/auth-stub.sql              # schéma auth minimal + rôles anon/authenticated/service_role
scripts/
  db-test.sh                              # lance un PostgreSQL 16 jetable, applique stub + migrations + seed
  bootstrap-architect.ts                  # nomme le premier architecte (clé service)
src/
  domain/scoring/rules.ts                 # schéma zod ScoringRule + barèmes UFOSTREET par défaut
  domain/theme/tokens.ts                  # schéma zod ThemeTokens + contrôle de contraste
  domain/theme/css-vars.ts                # ThemeTokens -> variables CSS
  lib/supabase/{server.ts,browser.ts,admin.ts}
  lib/auth/session.ts                     # utilisateur courant + rôles
  lib/mail/{mailer.ts,console-mailer.ts,resend-mailer.ts,templates.ts}
  app/layout.tsx, app/page.tsx
  app/connexion/page.tsx, app/connexion/actions.ts
  app/auth/callback/route.ts
  app/demande-acces/page.tsx, app/demande-acces/actions.ts
  app/espace/page.tsx                     # tableau de bord selon le rôle
  app/admin/layout.tsx                    # garde architecte
  app/admin/demandes/{page.tsx,actions.ts}
  app/admin/utilisateurs/{page.tsx,actions.ts}
  app/admin/comites/{page.tsx,actions.ts}
  app/admin/dispositifs/{page.tsx,[id]/page.tsx,actions.ts}
  app/admin/catalogue/{page.tsx,actions.ts}
  app/admin/parametres/{page.tsx,actions.ts}
  components/ui/*                         # boutons, champs, tableaux (Tailwind)
  components/theme/ProgramTheme.tsx       # injecte les variables CSS du dispositif
tests/
  db/harness.ts                           # connexion pg + asUser()
  db/*.test.ts
  unit/*.test.ts
  e2e/*.spec.ts
```

---

### Task 1: Scaffold de l'application et de l'outillage

**Files:**
- Create: `package.json`, `tsconfig.json`, `next.config.ts`, `vitest.config.ts`, `.env.example`, `src/app/layout.tsx`, `src/app/page.tsx`, `tests/unit/smoke.test.ts`, `.github/workflows/ci.yml`, `README.md`

**Interfaces:**
- Produces: scripts npm `dev`, `build`, `lint`, `typecheck`, `test:unit` (`vitest run tests/unit`), `test:db` (`bash scripts/db-test.sh && vitest run tests/db`), `test:e2e` (`playwright test --trace off`). Alias d'import `@/` → `src/`.

- [ ] **Step 0:** Dans `supabase/config.toml` (après `supabase init`, Task 2), activer `[auth] enable_anonymous_sign_ins = true` (utilisé par l'accès staff sans compte du module 2).
- [ ] **Step 1:** `pnpm create next-app@latest . --ts --tailwind --eslint --app --src-dir --import-alias "@/*" --use-pnpm` (dans le dépôt existant, sans écraser `docs/`). Ajouter `vitest`, `@vitest/coverage-v8`, `zod`, `@supabase/supabase-js`, `@supabase/ssr`, `pg`, `@types/pg`, `supabase` (CLI, dev), `@playwright/test`, `tsx`.
- [ ] **Step 2: Test de fumée** `tests/unit/smoke.test.ts` : `expect(1 + 1).toBe(2)` — vérifie seulement que Vitest est câblé.
- [ ] **Step 3:** `src/app/page.tsx` : page d'accueil minimale « Plateforme de tournois UFOLEP » avec liens « Se connecter » (`/connexion`) et « Demander un accès organisateur » (`/demande-acces`). `lang="fr"` dans `layout.tsx`.
- [ ] **Step 4:** `.env.example` : `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `MAIL_FROM`, `APP_URL`, `TEST_DATABASE_URL=postgres://postgres@127.0.0.1:54329/postgres`.
- [ ] **Step 5:** `.github/workflows/ci.yml` : job `checks` (Node 22, pnpm, `pnpm lint && pnpm typecheck && pnpm test:unit && pnpm build`). Les jobs `db` et `e2e` sont ajoutés aux tâches 2 et 11.
- [ ] **Step 6: Vérifier** `pnpm lint && pnpm typecheck && pnpm test:unit && pnpm build` → tout passe.
- [ ] **Step 7: Commit** `chore: scaffold Next.js, Vitest, CI`

---

### Task 2: Banc de test base de données (PostgreSQL local + stub auth)

**Files:**
- Create: `supabase/config.toml` (via `pnpm supabase init`), `supabase/test-support/auth-stub.sql`, `scripts/db-test.sh`, `tests/db/harness.ts`, `tests/db/harness.test.ts`
- Modify: `.github/workflows/ci.yml` (job `db`)

**Interfaces:**
- Produces:
  - `auth-stub.sql` : schéma `auth` avec `auth.users(id uuid pk, email text unique, email_confirmed_at timestamptz, is_anonymous bool not null default false, raw_user_meta_data jsonb default '{}')`, fonctions `auth.uid() returns uuid` et `auth.jwt() returns jsonb` lisant `current_setting('request.jwt.claims', true)`, rôles `anon`, `authenticated` (NOLOGIN) et `service_role` (NOLOGIN, BYPASSRLS), `grant usage on schema public, auth` aux trois rôles. Le stub n'est **jamais** appliqué sur Supabase.
  - `scripts/db-test.sh` : `initdb` dans un dossier temporaire, démarre PostgreSQL 16 sur le port **54329**, applique `auth-stub.sql`, puis toutes les migrations `supabase/migrations/*.sql` dans l'ordre, puis `supabase/seed.sql`. Idempotent : arrête et recrée l'instance si elle existe.
  - `tests/db/harness.ts` :
    - `export const db: { query<T>(sql: string, params?: unknown[]): Promise<T[]> }` (connexion superuser, `TEST_DATABASE_URL`)
    - `export async function createUser(opts?: { email?: string; confirmed?: boolean; anonymous?: boolean }): Promise<string>` → insère dans `auth.users`, renvoie l'id
    - `export async function asUser<T>(userId: string | null, fn: (q: Query) => Promise<T>): Promise<T>` → transaction, `set local role authenticated` (ou `anon` si `null`), `set local request.jwt.claims = '{"sub": "<id>", "role": "authenticated"}'`, exécute `fn`, **rollback** systématique.
    - `export async function expectDenied(p: Promise<unknown>): Promise<void>` → réussit si la requête lève une erreur PostgreSQL de droits (`42501`) ou d'exception levée par une fonction (`P0001`).

- [ ] **Step 1: Test** `tests/db/harness.test.ts` :
  - `asUser(id, q => q('select auth.uid() as id'))` renvoie `id`.
  - `asUser(null, q => q('select auth.uid() as id'))` renvoie `null`.
  - `asUser(id, q => q("select current_user"))` renvoie `authenticated`.
- [ ] **Step 2:** Lancer `pnpm test:db` → échec (rien n'existe).
- [ ] **Step 3:** Écrire stub, script et harness.
- [ ] **Step 4:** `pnpm test:db` → PASS.
- [ ] **Step 5:** Job CI `db` : `sudo apt-get install -y postgresql-16` (si absent), puis `pnpm test:db`.
- [ ] **Step 6: Commit** `test: banc PostgreSQL local avec stub auth Supabase`

---

### Task 3: Schéma cœur (dispositifs, comités, profils, rôles, paramètres, audit)

**Files:**
- Create: `supabase/migrations/20261201000100_core_schema.sql`, `supabase/seed.sql` (partie comités + dispositif), `tests/db/core-schema.test.ts`

**Interfaces:**
- Produces (tables `public`) :
  - `type app_role as enum ('architect','committee_manager','tournament_manager','staff')`
  - `programs(id uuid pk default gen_random_uuid(), slug text unique not null, name text not null, theme jsonb not null, is_active bool not null default true, created_at timestamptz default now())`
  - `committees(id uuid pk, code text unique not null, name text not null, department text not null, region text, is_active bool default true)`
  - `profiles(id uuid pk references auth.users on delete cascade, email text, first_name text, last_name text, is_anonymous bool not null default false, created_at timestamptz default now())` — `email` **nullable** : le staff accède sans compte via une session anonyme Supabase (module 2, spec §5) ; trigger `on auth.users insert` → crée le profil (prénom/nom depuis `raw_user_meta_data`, `is_anonymous` depuis `auth.users.is_anonymous`).
  - `role_assignments(id uuid pk, user_id uuid not null references profiles on delete cascade, role app_role not null, committee_id uuid references committees, tournament_id uuid, granted_by uuid references profiles, created_at timestamptz default now())` ; contrainte `unique nulls not distinct (user_id, role, committee_id, tournament_id)` ; `check` de périmètre :
    - `architect` → `committee_id is null and tournament_id is null`
    - `committee_manager`, `tournament_manager` → `committee_id is not null and tournament_id is null`
    - `staff` → `tournament_id is not null`
    - (`tournament_id` sans clé étrangère : ajoutée au module 2.)
  - `platform_settings(id bool pk default true check (id), public_refresh_seconds int not null default 10 check (public_refresh_seconds between 3 and 120), committee_managers_enabled bool not null default false)` + une ligne insérée.
  - `audit_log(id bigint generated always as identity pk, actor_id uuid, action text not null, entity text not null, entity_id text, details jsonb not null default '{}', created_at timestamptz default now())`
- Seed :
  - dispositif `ufostreet` (« UFOSTREET ») avec thème provisoire neutre conforme à `ThemeTokens` (Task 7).
  - comités : un par département français (01–95 hors 20, 2A, 2B, 971–976), `code` = numéro, `name` = `Comité UFOLEP <département>` ; `54` = Meurthe-et-Moselle, région Grand Est.

- [ ] **Step 1: Tests** `tests/db/core-schema.test.ts` :
  - insérer `role_assignments` `architect` avec `committee_id` non nul → erreur de contrainte (`23514`).
  - `tournament_manager` sans `committee_id` → `23514`.
  - doublon exact `(user, tournament_manager, comité 54)` → `23505`.
  - `createUser({email:'a@x.fr'})` crée une ligne `profiles` avec le même id et l'e-mail.
  - `createUser({anonymous:true})` crée un profil avec `email` nul et `is_anonymous = true`.
  - `select count(*) from committees` ≥ 101 ; le comité `54` existe avec `name = 'Comité UFOLEP Meurthe-et-Moselle'`.
  - `platform_settings.public_refresh_seconds = 10` ; `update ... set public_refresh_seconds = 2` → `23514`.
- [ ] **Step 2:** `pnpm test:db` → FAIL.
- [ ] **Step 3:** Écrire la migration et le seed.
- [ ] **Step 4:** `pnpm test:db` → PASS.
- [ ] **Step 5: Commit** `feat(db): schéma cœur — dispositifs, comités, profils, rôles, paramètres, audit`

---

### Task 4: Fonctions d'accès et politiques RLS du cœur

**Files:**
- Create: `supabase/migrations/20261201000200_access_helpers_rls.sql`, `tests/db/rls-core.test.ts`

**Interfaces:**
- Produces (toutes `stable security definer set search_path = ''`) :
  - `public.is_architect() returns boolean`
  - `public.has_committee_role(p_committee_id uuid, p_roles public.app_role[]) returns boolean`
  - `public.can_manage_committee_access(p_committee_id uuid) returns boolean` = architecte, **ou** (`committee_managers_enabled` et `committee_manager` de ce comité).
- Politiques (RLS activée partout ; aucune politique d'écriture directe pour `role_assignments`, `audit_log`) :
  - `programs` : lecture `anon`+`authenticated` si `is_active` (architecte : tout) ; écriture architecte seulement.
  - `committees` : lecture pour tous ; écriture architecte.
  - `profiles` : lecture de son propre profil, ou architecte, ou `can_manage_committee_access` d'un comité où la personne a un rôle ; mise à jour de son propre `first_name`/`last_name` seulement.
  - `role_assignments` : lecture des siens, ou architecte ; **aucun** insert/update/delete direct (passage obligatoire par les RPC de la Task 5).
  - `platform_settings` : lecture pour tous ; mise à jour architecte.
  - `audit_log` : lecture architecte ; aucune écriture directe.
- Triggers d'audit (`security definer`) : `after update` sur `programs` (`program.updated`, `details` = anciennes/nouvelles valeurs du thème) et sur `platform_settings` (`settings.updated`), `actor_id = auth.uid()`.

- [ ] **Step 1: Tests** `tests/db/rls-core.test.ts` (fixtures : un architecte, un chargé du comité 54, un chargé du comité 57, un utilisateur sans rôle) :
  - `anon` lit `committees` et le dispositif actif ; ne lit pas `profiles` (0 ligne).
  - l'utilisateur sans rôle : `insert into role_assignments (user_id, role) values (auth.uid(), 'architect')` → `expectDenied`.
  - le chargé 54 : `update programs set name='X'` → 0 ligne modifiée ; `insert into committees` → refus.
  - le chargé 54 ne voit pas le profil du chargé 57 ; l'architecte voit les deux.
  - le chargé 54 modifie son `first_name` → OK ; modifie l'`email` d'un autre profil → 0 ligne.
  - `is_architect()` vrai pour l'architecte, faux pour les autres ; `has_committee_role(<54>, '{tournament_manager}')` vrai pour le chargé 54 seulement.
  - requête de contrôle : `select tablename from pg_tables where schemaname='public' and not rowsecurity` → aucune ligne.
  - l'architecte modifie le thème du dispositif → une ligne `audit_log` `program.updated` avec son `actor_id`.
- [ ] **Step 2:** `pnpm test:db` → FAIL.
- [ ] **Step 3:** Écrire la migration.
- [ ] **Step 4:** `pnpm test:db` → PASS.
- [ ] **Step 5: Commit** `feat(db): fonctions d'accès et RLS du cœur`

---

### Task 5: Demandes d'accès, décision, gestion des rôles (RPC)

**Files:**
- Create: `supabase/migrations/20261201000300_access_requests.sql`, `tests/db/access-requests.test.ts`, `tests/db/roles.test.ts`

**Interfaces:**
- Consumes: `is_architect`, `has_committee_role`, `can_manage_committee_access` (Task 4).
- Produces:
  - `type access_request_status as enum ('pending','approved','rejected')`
  - `access_requests(id uuid pk, user_id uuid not null references profiles, committee_id uuid not null references committees, function_title text not null, message text, status access_request_status not null default 'pending', decided_by uuid references profiles, decided_at timestamptz, decision_note text, created_at timestamptz default now())` + index unique partiel `(user_id) where status = 'pending'`.
  - RLS : lecture de ses propres demandes, ou `can_manage_committee_access(committee_id)` ; aucune écriture directe.
  - `public.submit_access_request(p_committee_id uuid, p_function_title text, p_message text) returns uuid` — exige `auth.uid()` non nul et `auth.users.email_confirmed_at` non nul (sinon `raise exception 'EMAIL_NOT_CONFIRMED'`) ; refuse si déjà `tournament_manager` de ce comité (`'ALREADY_GRANTED'`) ; refuse si une demande `pending` existe (`'REQUEST_ALREADY_PENDING'`) ; `function_title` non vide, ≤ 120 caractères. Écrit `audit_log` (`access_request.submitted`).
  - `public.decide_access_request(p_request_id uuid, p_approve boolean, p_note text default null) returns void` — exige `can_manage_committee_access` du comité ; verrouille la ligne (`for update`) ; refuse si statut ≠ `pending` (`'REQUEST_ALREADY_DECIDED'`) ; si approuvée, insère `role_assignments(tournament_manager, committee_id)` (`on conflict do nothing`) ; renseigne `decided_by/decided_at/decision_note` ; écrit `audit_log` (`access_request.approved|rejected`).
  - `public.grant_role(p_user_id uuid, p_role public.app_role, p_committee_id uuid default null, p_tournament_id uuid default null) returns uuid` — `architect` : seul un architecte peut l'attribuer ; `tournament_manager`/`committee_manager` : architecte ou `can_manage_committee_access` (mais `committee_manager` : architecte seulement) ; `staff` : refusé ici (`'USE_TOURNAMENT_STAFF_FLOW'`, module 2). Audit `role.granted`.
  - `public.revoke_role(p_assignment_id uuid) returns void` — mêmes droits que l'attribution ; refuse de retirer le **dernier** `architect` (`'LAST_ARCHITECT'`). Audit `role.revoked`.
  - `public.list_pending_access_requests()` n'est pas nécessaire : la RLS suffit pour `select`.

- [ ] **Step 1: Tests** `tests/db/access-requests.test.ts` :
  - utilisateur non confirmé → `submit_access_request` lève `EMAIL_NOT_CONFIRMED`.
  - utilisateur anonyme (`createUser({anonymous:true})`) → `submit_access_request` lève `EMAIL_NOT_CONFIRMED`.
  - utilisateur confirmé → renvoie un id, statut `pending`, une ligne `audit_log` `access_request.submitted`.
  - deuxième soumission → `REQUEST_ALREADY_PENDING`.
  - un chargé 54 qui redemande le 54 → `ALREADY_GRANTED`.
  - utilisateur sans rôle appelle `decide_access_request` → `expectDenied`.
  - `update access_requests set status='approved'` en direct par le demandeur → 0 ligne / refus.
  - architecte approuve → `role_assignments` contient `(user, tournament_manager, 54)` ; statut `approved` ; `decided_by` = architecte.
  - seconde décision sur la même demande → `REQUEST_ALREADY_DECIDED` et toujours **une seule** ligne de rôle.
  - refus → statut `rejected`, aucun rôle créé ; le demandeur peut ensuite soumettre une nouvelle demande.
  - avec `committee_managers_enabled = false`, un `committee_manager` du 54 ne peut pas décider ; après `update platform_settings set committee_managers_enabled = true` (superuser), il le peut pour le 54, pas pour le 57.
- [ ] **Step 2: Tests** `tests/db/roles.test.ts` :
  - un chargé 54 appelle `grant_role(x, 'architect')` → refus.
  - l'architecte attribue `architect` à B → OK, ligne d'audit `role.granted`.
  - avec deux architectes, l'un retire l'autre → OK ; le dernier retire son propre rôle → `LAST_ARCHITECT`.
  - `grant_role(x, 'staff', null, gen_random_uuid())` → `USE_TOURNAMENT_STAFF_FLOW`.
- [ ] **Step 3:** `pnpm test:db` → FAIL.
- [ ] **Step 4:** Écrire la migration.
- [ ] **Step 5:** `pnpm test:db` → PASS.
- [ ] **Step 6: Commit** `feat(db): demandes d'accès et gestion des rôles par RPC`

---

### Task 6: Barèmes (domaine) et catalogue d'activités

**Files:**
- Create: `src/domain/scoring/rules.ts`, `tests/unit/scoring-rules.test.ts`, `supabase/migrations/20261201000400_activity_catalogue.sql`, `tests/db/catalogue.test.ts`
- Modify: `supabase/seed.sql` (familles + catalogue officiel)

**Interfaces:**
- Produces (TypeScript, `src/domain/scoring/rules.ts`) :
  ```ts
  export type ScoringRule =
    | { type: 'versus'; win: number; draw: number; loss: number; tieCountsAsWin?: boolean }
    | { type: 'cooperation'; success: number; failure: number }
    | { type: 'winners'; winner: number; other: number; tieCountsAsWin?: boolean }
    | { type: 'ranking'; places: number[]; others: number }
    | { type: 'contract'; fulfilled: number; failed: number };
  export const scoringRuleSchema: z.ZodType<ScoringRule>;   // points entiers 0..100, places non vide et décroissant au sens large
  export const UFOSTREET_DEFAULT_RULES: Record<'versus'|'cooperation'|'winners'|'ranking'|'contract', ScoringRule>;
  export function parseScoringRule(input: unknown): ScoringRule; // lève ZodError
  ```
- Produces (SQL) :
  - `activity_families(id text pk, label text not null, sort_order int not null, in_rotation bool not null)` — seed : `classic` « Classique », `citizenship` « Sport‑Citoyenneté », `urban` « Cultures urbaines », `freestyle` « Freestyle imposé » (in_rotation vrai) ; `rupture` « Rupture », `social` « 11 Story Insta » (in_rotation faux).
  - `activities(id uuid pk, program_id uuid not null references programs, family_id text not null references activity_families, committee_id uuid references committees, name text not null, description text, default_rule jsonb not null, default_duration_minutes int not null default 10 check (default_duration_minutes >= 1), is_archived bool not null default false, created_by uuid references profiles, created_at timestamptz default now())` ; `committee_id is null` = catalogue officiel ; `check (default_rule->>'type' in ('versus','cooperation','winners','ranking','contract'))` ; unique `(program_id, committee_id, name)` nulls not distinct.
  - RLS : lecture pour tous des activités officielles non archivées ; lecture des activités d'un comité par ses `tournament_manager`/`committee_manager` et l'architecte ; insert/update : architecte (tout), `tournament_manager` du comité pour `committee_id = son comité` uniquement (jamais `committee_id is null`).
  - Seed du catalogue officiel UFOSTREET (livret) : Classique — Foot à 5, Basket 3c3, Panna (`versus`) ; Sport‑Citoyenneté — Santé, Égalité, Liberté, Prévention, Transition écologique (`versus`) ; Cultures urbaines — une activité par pratique de la liste officielle (Foot à 5 / Street Soccer, Basket 3c3 / Street Basket, Workout / Fitness, Street Workout, Freestyle, Danse urbaine, Double Dutch, Parkour, Art du déplacement, FreeRun, Chase Tag, Athlétisme / Golden blocks, Wheeling, BMX, Skateboard, Trottinette, Roller, HomeBall, Street Golf, Rap / Slam / Beat Box, Graff, Scratch / DJing, Photographie, Vidéo / Court métrage, Baseball5) (`versus`, la coopération se choisit au niveau du tournoi) ; Freestyle imposé — Foot, Basket, Breaking (`versus`) ; Rupture — 1 contre 1, Agilité, Parkour/Workout (`winners` 3/0, durée 20), Talent UFO STREET (`ranking` [6,4,3] autres 2, durée 30) ; 11 Story Insta (`contract` 6/0).

- [ ] **Step 1: Tests unitaires** `tests/unit/scoring-rules.test.ts` :
  - `UFOSTREET_DEFAULT_RULES.versus` vaut `{type:'versus', win:4, draw:2, loss:2}` ; `.cooperation` `{success:4, failure:2}` ; `.winners` `{winner:3, other:0}` ; `.ranking` `{places:[6,4,3], others:2}` ; `.contract` `{fulfilled:6, failed:0}`.
  - `parseScoringRule({type:'versus', win:-1, draw:0, loss:0})` lève.
  - `parseScoringRule({type:'ranking', places:[], others:0})` lève ; `places:[3,4]` lève (croissant).
  - `parseScoringRule({type:'inconnu'})` lève.
- [ ] **Step 2: Tests DB** `tests/db/catalogue.test.ts` :
  - le seed contient 6 familles et l'activité officielle « Basket 3c3 » avec `default_rule->>'win' = '4'`.
  - le chargé 54 crée une activité `committee_id = 54` → OK ; `committee_id = 57` → refus ; `committee_id null` → refus.
  - le chargé 57 ne voit pas l'activité personnalisée du 54 ; `anon` voit les officielles.
  - `default_rule = '{"type":"x"}'` → `23514`.
- [ ] **Step 3:** lancer `pnpm test:unit && pnpm test:db` → FAIL.
- [ ] **Step 4:** Implémenter `rules.ts`, la migration et le seed.
- [ ] **Step 5:** lancer → PASS.
- [ ] **Step 6: Commit** `feat: barèmes paramétrables et catalogue officiel UFOSTREET`

---

### Task 7: Thème par dispositif

**Files:**
- Create: `src/domain/theme/tokens.ts`, `src/domain/theme/css-vars.ts`, `tests/unit/theme.test.ts`, `src/components/theme/ProgramTheme.tsx`, `supabase/migrations/20261201000500_storage.sql`
- Modify: `src/app/layout.tsx`, `src/app/globals.css` (couleurs Tailwind branchées sur les variables)

**Interfaces:**
- Produces:
  ```ts
  export type ThemeTokens = {
    colors: { primary: string; onPrimary: string; secondary: string; onSecondary: string;
              accent: string; background: string; surface: string; text: string; muted: string };
    fonts: { heading: string; body: string };      // noms de familles Google Fonts
    logoPath: string | null;                       // chemin dans le bucket `program-assets`
  };
  export const themeTokensSchema: z.ZodType<ThemeTokens>;
  export function contrastRatio(hexA: string, hexB: string): number;        // formule WCAG 2.x
  export function validateTheme(input: unknown): { ok: true; theme: ThemeTokens } | { ok: false; errors: string[] };
  export const PROVISIONAL_UFOSTREET_THEME: ThemeTokens;                    // neutre, en attendant la charte
  export function themeToCssVars(theme: ThemeTokens): Record<`--${string}`, string>; // --color-primary, --font-heading, …
  ```
- `validateTheme` exige : couleurs `#RRGGBB` ; contraste ≥ 4.5 pour `text`/`background`, `text`/`surface`, `onPrimary`/`primary`, `onSecondary`/`secondary` ; messages d'erreur en français (ex. « Contraste insuffisant entre le texte et le fond (3.1:1, minimum 4.5:1) »).
- `ProgramTheme({ theme, children })` : composant serveur qui pose les variables CSS sur un conteneur.
- Migration storage : `do $$ begin if exists (select 1 from pg_namespace where nspname='storage') then … end if; end $$;` crée le bucket public `program-assets` ; écriture réservée à `public.is_architect()`.

- [ ] **Step 1: Tests** `tests/unit/theme.test.ts` :
  - `contrastRatio('#000000','#FFFFFF')` ≈ 21 (à 0.01 près) ; `contrastRatio('#777777','#FFFFFF')` ≈ 4.48.
  - `validateTheme(PROVISIONAL_UFOSTREET_THEME).ok === true`.
  - couleur `'red'` → `ok:false`, une erreur mentionnant le champ.
  - `onPrimary = primary` → `ok:false`, erreur « Contraste insuffisant ».
  - `themeToCssVars(PROVISIONAL_UFOSTREET_THEME)['--color-primary'] === PROVISIONAL_UFOSTREET_THEME.colors.primary`.
- [ ] **Step 2:** `pnpm test:unit` → FAIL.
- [ ] **Step 3:** Implémenter ; dans `seed.sql`, le thème du dispositif `ufostreet` reprend exactement `PROVISIONAL_UFOSTREET_THEME` (écrire la même valeur JSON).
- [ ] **Step 4:** `pnpm test:unit && pnpm test:db` → PASS.
- [ ] **Step 5: Commit** `feat: thème dynamique par dispositif avec contrôle de contraste`

---

### Task 8: Clients Supabase, session, connexion, premier architecte

**Files:**
- Create: `src/lib/supabase/server.ts`, `src/lib/supabase/browser.ts`, `src/lib/supabase/admin.ts`, `proxy.ts`, `src/lib/auth/session.ts`, `src/app/connexion/page.tsx`, `src/app/connexion/actions.ts`, `src/app/auth/callback/route.ts`, `src/app/espace/page.tsx`, `scripts/bootstrap-architect.ts`, `tests/unit/session.test.ts`

**Interfaces:**
- Produces:
  - `createServerSupabase(): Promise<SupabaseClient>` (cookies Next, clé anon) ; `createBrowserSupabase(): SupabaseClient` ; `createAdminSupabase(): SupabaseClient` (clé service, **uniquement** dans scripts et actions serveur explicitement listées).
  - `type SessionUser = { id: string; email: string; firstName: string | null; lastName: string | null; roles: { role: AppRole; committeeId: string | null; tournamentId: string | null }[] }`
  - `getSessionUser(): Promise<SessionUser | null>` ; `requireArchitect(): Promise<SessionUser>` (redirige vers `/connexion` si non connecté, `notFound()` si pas architecte).
  - `homePathFor(user: SessionUser): string` — `/admin/demandes` si architecte ; `/espace` sinon.
  - Actions : `signInWithPassword(formData)`, `sendMagicLink(formData)`, `signOut()`.
  - `pnpm bootstrap:architect <email>` → donne le rôle `architect` à un compte existant (clé service), écrit l'audit `role.granted` avec `actor_id = null`.
- `/espace` : si `tournament_manager` → « Mes tournois » (liste vide + message « La création de tournoi arrive avec le module 2 ») ; si aucun rôle → état de la demande d'accès (en attente / refusée avec motif / aucune → lien vers `/demande-acces`).

- [ ] **Step 1: Tests** `tests/unit/session.test.ts` : `homePathFor` renvoie `/admin/demandes` pour un utilisateur avec un rôle `architect`, `/espace` pour un `tournament_manager`, `/espace` sans rôle.
- [ ] **Step 2:** `pnpm test:unit` → FAIL.
- [ ] **Step 3:** Implémenter clients, `proxy.ts` (rafraîchit la session sur toutes les routes sauf assets), session, pages et script. Messages d'erreur de connexion en français.
- [ ] **Step 4:** `pnpm test:unit && pnpm typecheck && pnpm build` → PASS.
- [ ] **Step 5: Commit** `feat: authentification, session et amorçage du premier architecte`

---

### Task 9: Demande d'accès (formulaire) et e-mails

**Files:**
- Create: `src/lib/mail/mailer.ts`, `src/lib/mail/console-mailer.ts`, `src/lib/mail/resend-mailer.ts`, `src/lib/mail/templates.ts`, `src/app/demande-acces/page.tsx`, `src/app/demande-acces/actions.ts`, `tests/unit/mail-templates.test.ts`, `tests/unit/access-request-errors.test.ts`

**Interfaces:**
- Consumes: RPC `submit_access_request` (Task 5), `getSessionUser` (Task 8).
- Produces:
  - `interface Mailer { send(msg: { to: string[]; subject: string; text: string; html: string }): Promise<void> }` ; `getMailer(): Mailer` → `ResendMailer` si `RESEND_API_KEY`, sinon `ConsoleMailer`.
  - `templates.ts` : `newAccessRequestEmail(p: { requesterName: string; requesterEmail: string; committeeName: string; functionTitle: string; message: string | null; reviewUrl: string })`, `accessRequestDecisionEmail(p: { approved: boolean; committeeName: string; note: string | null; appUrl: string })` → `{ subject, text, html }`.
  - `accessRequestErrorMessage(code: string): string` — `EMAIL_NOT_CONFIRMED` → « Confirmez d'abord votre adresse e-mail (lien reçu par e-mail). » ; `REQUEST_ALREADY_PENDING` → « Une demande est déjà en cours d'examen. » ; `ALREADY_GRANTED` → « Vous êtes déjà chargé·e de tournoi pour ce comité. » ; autre → « Une erreur est survenue, réessayez. »
  - Parcours `/demande-acces` : si non connecté, formulaire d'inscription (prénom, nom, e-mail, mot de passe) → `supabase.auth.signUp` avec redirection vers `/auth/callback?next=/demande-acces` ; une fois connecté et confirmé, formulaire (comité — liste des comités actifs triée par code, fonction, message) → RPC → e-mail aux architectes (liste lue via `createAdminSupabase`) → page de confirmation.

- [ ] **Step 1: Tests** :
  - `newAccessRequestEmail(...)` : `subject` contient le nom du comité ; `text` contient `reviewUrl` et l'e-mail du demandeur ; le `html` échappe `<script>` présent dans `message`.
  - `accessRequestDecisionEmail({approved:false, note:'Hors réseau', …}).text` contient « Hors réseau ».
  - `accessRequestErrorMessage('REQUEST_ALREADY_PENDING')` renvoie le texte exact ci-dessus.
- [ ] **Step 2:** `pnpm test:unit` → FAIL.
- [ ] **Step 3:** Implémenter mailers, gabarits, page et action.
- [ ] **Step 4:** `pnpm test:unit && pnpm typecheck` → PASS.
- [ ] **Step 5: Commit** `feat: formulaire de demande d'accès et notifications e-mail`

---

### Task 10: Administration architecte

**Files:**
- Create: `src/app/admin/layout.tsx`, `src/app/admin/demandes/{page.tsx,actions.ts}`, `src/app/admin/utilisateurs/{page.tsx,actions.ts}`, `src/app/admin/comites/{page.tsx,actions.ts}`, `src/app/admin/dispositifs/{page.tsx,[id]/page.tsx,actions.ts}`, `src/app/admin/catalogue/{page.tsx,actions.ts}`, `src/app/admin/parametres/{page.tsx,actions.ts}`, `src/components/ui/*`, `tests/unit/admin-forms.test.ts`

**Interfaces:**
- Consumes: `requireArchitect` (Task 8), RPC `decide_access_request`, `grant_role`, `revoke_role` (Task 5), `validateTheme` (Task 7), `parseScoringRule` (Task 6), `getMailer` + `accessRequestDecisionEmail` (Task 9).
- Produces (écrans, tous derrière `requireArchitect`, navigation latérale sur ordinateur, menu repliable sur mobile) :
  - **Demandes** : onglets En attente / Traitées ; par demande : nom, e-mail, comité, fonction, message, date ; boutons Valider / Refuser (motif facultatif) → RPC puis e-mail au demandeur. Compteur des demandes en attente dans la navigation.
  - **Utilisateurs** : recherche par nom/e-mail ; rôles de chaque personne ; attribuer `architect` ou `tournament_manager` (+ comité) ; retirer un rôle (confirmation). Erreur `LAST_ARCHITECT` affichée : « Impossible de retirer le dernier architecte de la plateforme. »
  - **Comités** : liste filtrable ; créer / modifier nom, région, actif.
  - **Dispositifs** : liste ; fiche avec éditeur de couleurs (sélecteur + saisie hex), polices, envoi du logo (bucket `program-assets`), **aperçu en direct** (en-tête, bouton, carte de classement factice) ; enregistrement refusé avec les messages de `validateTheme`.
  - **Catalogue** : activités officielles par famille ; créer / modifier / archiver ; éditeur de barème selon le type (champs numériques) validé par `parseScoringRule`.
  - **Paramètres** : `public_refresh_seconds` (3–120) ; `committee_managers_enabled` (interrupteur, avec texte explicatif « Permet aux responsables de comité de valider les demandes de leur comité »).
  - Validation des formulaires côté serveur via zod, en plus des contraintes en base.

- [ ] **Step 1: Tests** `tests/unit/admin-forms.test.ts` (schémas zod exportés par les `actions.ts`) :
  - `settingsFormSchema.parse({ publicRefreshSeconds: '2', committeeManagersEnabled: 'off' })` lève ; `'10'` passe et donne `10`.
  - `activityFormSchema` refuse un nom vide et une durée < 1 ; accepte une règle `UFOSTREET_DEFAULT_RULES.versus`.
  - `committeeFormSchema` refuse un `code` vide.
- [ ] **Step 2:** `pnpm test:unit` → FAIL.
- [ ] **Step 3:** Implémenter les écrans et actions (chaque action rappelle `requireArchitect()` côté serveur, même si le layout le fait déjà).
- [ ] **Step 4:** `pnpm test:unit && pnpm typecheck && pnpm build` → PASS.
- [ ] **Step 5: Commit** `feat: administration architecte`

---

### Task 11: Parcours bout-en-bout et CI complète

**Files:**
- Create: `playwright.config.ts`, `tests/e2e/access-flow.spec.ts`, `tests/e2e/admin-guard.spec.ts`, `scripts/e2e-setup.ts`
- Modify: `.github/workflows/ci.yml` (job `e2e`)

**Interfaces:**
- Consumes: tout le module.
- `scripts/e2e-setup.ts` : contre la pile locale `supabase start`, crée (clé service) un architecte confirmé `architecte@test.local` et un utilisateur confirmé `demandeur@test.local`.
- E-mails en E2E : `ConsoleMailer` (pas de `RESEND_API_KEY`).

- [ ] **Step 1: Tests** :
  - `access-flow.spec.ts` : le demandeur se connecte, soumet une demande pour le comité 54 (« Coordinateur UFOSTREET ») → voit « Demande envoyée » ; l'architecte se connecte, voit la demande dans « En attente », valide ; le demandeur rafraîchit `/espace` → voit « Mes tournois ».
  - `admin-guard.spec.ts` : le demandeur ouvre `/admin/demandes` → page 404 ; un visiteur non connecté → redirection `/connexion`.
  - au viewport mobile (`devices['Pixel 7']`), `/demande-acces` n'a pas de défilement horizontal (`document.documentElement.scrollWidth <= window.innerWidth`).
- [ ] **Step 2:** Job CI `e2e` : `supabase start`, `supabase db reset` (migrations + seed), `tsx scripts/e2e-setup.ts`, `pnpm build && pnpm start &`, `pnpm test:e2e`.
- [ ] **Step 3:** Exécuter localement si Docker le permet, sinon pousser et vérifier le job CI → PASS.
- [ ] **Step 4: Commit** `test(e2e): parcours demande d'accès et garde administrateur`

---

### Task 12: Mise en ligne (nécessite les comptes du porteur)

**Files:**
- Create: `docs/deploiement.md`
- Modify: `next.config.ts`, `package.json` (adaptateur Cloudflare `@opennextjs/cloudflare`, script `deploy`), `wrangler.jsonc`

**Interfaces:**
- Requiert du porteur : un projet Supabase gratuit en région UE, un compte Cloudflare (gratuit), une clé Resend (gratuite) et l'adresse d'expédition.

- [ ] **Step 1:** Configurer l'adaptateur OpenNext pour Cloudflare ; `pnpm build` et `pnpm preview` locaux → l'accueil s'affiche.
- [ ] **Step 2:** `docs/deploiement.md` : création du projet Supabase (région UE), `supabase link`, `supabase db push`, exécution de `seed.sql`, URL de redirection Auth (`<APP_URL>/auth/callback`), variables d'environnement Cloudflare, `pnpm deploy`, `pnpm bootstrap:architect <e-mail du porteur>`.
- [ ] **Step 3:** Avec le porteur : déployer, nommer le premier architecte, faire une demande d'accès réelle de bout en bout.
- [ ] **Step 4: Commit** `chore: déploiement Cloudflare + Supabase`

---

## Hors de ce plan (plans suivants)

Module 2 (tournoi, inscriptions, staff, données joueur·ses avec API Adresse), Module 3 (rotations, planning, plan du site), Module 4 (jour J, instantanés publics, présentateur, chrono), Module 5 (phase finale optionnelle), Module 6 (après-tournoi, statistiques). Chacun aura son propre plan, écrit à la fin du module précédent pour tenir compte du code réel.
