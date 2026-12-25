# Module 7 — Identité graphique : plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Habiller tout le site et tous ses documents aux couleurs UFOLEP / UFOSTREET (bandeau de logos, boîte à outils « urbaine », pages refaites, bas de page, PDF, Excel, badges animés), ajouter logo de structure, affiche et suppression de tournoi.

**Architecture:** Des primitives d'interface partagées (`src/components/ui/*`, utilitaires CSS dans `globals.css`) portent tout le style ; les pages les consomment. Le « chrome » (bandeau + en-tête + bas de page) sort du layout racine vers des groupes de routes `(site)` et `(tournoi)` pour que les pages d'un tournoi passent le logo de structure. Logo et affiche sont envoyés du navigateur vers le bucket `tournament-assets` puis enregistrés par des fonctions SQL ; PDF et Excel (déjà produits dans le navigateur) chargent les logos par URL.

**Tech Stack:** Next.js 16.4 (lire `node_modules/next/dist/docs/` avant tout code de routage — AGENTS.md), React 19, TypeScript, Tailwind 4, zod 4, Supabase (Postgres, RLS, Storage), pdfmake 0.3, exceljs 4, pdfjs-dist (nouveau, chargé à la demande), Vitest, Playwright, pnpm.

**Spec:** `docs/superpowers/specs/2026-12-25-module-7-identite-graphique-design.md` (maquettes de référence : `docs/superpowers/specs/module-7-maquettes/*.dc.html`, et https://claude.ai/artifact/L5vQxSHJzGguHnT1rJtjDm).

## Global Constraints

- Palette inchangée : noir #111111, blanc, jaune #FFD400, rouge #E4002B ; fond « papier » #F5F4F0 ; titres Bebas Neue, texte Inter. Dans le code, passer par les jetons du thème (`primary`, `secondary`, `accent`, `on-*`) partout où ils existent ; #F5F4F0 devient le jeton `--color-paper`.
- Logos fixes dans `public/brand/` (déjà présents, ne pas les régénérer) : `ufolep-couleur|noir|blanc.png`, `ufolep54-couleur|noir|blanc.png`, `ufostreet-league-blanc|noir.png`, `ufostreet-blanc|noir.png`, `texture-mur.png`, `pinceau-jaune.png`.
- Bandeau V3 : bande blanche, UFOLEP national coin gauche (40 px de haut sur ordinateur), UFOLEP 54 coin droit (50 px), logo de structure centré sans fond (74 px), ~60 % sur téléphone, aucun défilement horizontal à 320 px. Logos UFOLEP toujours présents, opacité pleine. Masqué à l'impression.
- Textes alternatifs : « UFOLEP », « UFOLEP Meurthe-et-Moselle », nom de la structure ou « Structure organisatrice ».
- Contraste texte ≥ 4.5:1 ; boutons ≥ 44 px de haut ; focus clavier visible ; toute animation coupée sous `prefers-reduced-motion: reduce` et à l'impression.
- Aucun traitement d'image côté serveur (Workers 10 ms CPU) : réduction et conversion PDF→image dans le navigateur.
- Formats : logo de structure PNG/JPEG/WebP en entrée, enregistré en PNG ≤ 600 px de large et ≤ 1 Mo ; affiche image ≤ 1 600 px de haut, ≤ 1 Mo, enregistrée en WebP ; affiche PDF ≤ 10 Mo (première page rendue en WebP, PDF gardé). SVG refusé.
- Chemins de stockage : `<tournoi>/logo-<horodatage>.png`, `<tournoi>/affiche-<horodatage>.webp`, `<tournoi>/affiche-<horodatage>.pdf`.
- Tournoi archivé : logo, affiche, suppression indisponibles (UI masquée, base refuse).
- Suppression : statuts `draft`, `registration_open`, `registration_closed` seulement ; confirmation en retapant le nom.
- Badges : paliers `[1, 2, 3, 4, 5, 7, 10]` ; ≥ 10 → 10 ; libellés inchangés (« 1 UFOSTREET déjà fait », « N UFOSTREET déjà faits »).
- Espaces chargé/architecte : vouvoiement. Pages publiques : ton actuel conservé.
- Ne jamais casser les noms accessibles utilisés par les tests e2e (libellés de boutons, champs, liens) sans mettre à jour le test dans la même tâche.
- Chaque tâche finit par `pnpm typecheck`, `pnpm lint`, `pnpm test:unit` verts (et `pnpm test:db` / e2e quand la tâche le dit).

## Review Focus

1. Logo de structure très large (5:1) ou très haut (1:3), nom de structure de 120 caractères : le bandeau reste sur une ligne lisible, sans débordement, à 320 px comme à 1 440 px.
2. Logo de structure introuvable (fichier supprimé, 404) ou affiche absente : les pages s'affichent sans trou et les PDF/Excel se génèrent quand même, sans le logo.
3. Affiche PDF protégée, corrompue, de 40 pages ou de 9,9 Mo : message clair ou rendu de la seule page 1 ; rien d'enregistré en cas d'échec ; aucun blocage de l'onglet.
4. Suppression demandée sur un tournoi passé « En cours » entre l'affichage et le clic : la base refuse, message clair, rien de supprimé.
5. Impression d'une page du chargé (liste d'équipes) : bandeau, en-tête, bas de page masqués ; badges en version fixe.

---

### Task 1: Fondations visuelles et primitives

**Files:**
- Modify: `src/app/globals.css`, `src/components/ui/Button.tsx`, `src/components/ui/Field.tsx`, `src/components/ui/Table.tsx`
- Create: `src/components/ui/StatusTag.tsx`, `src/components/ui/StatTile.tsx`, `src/components/ui/SectionTitle.tsx`, `src/components/ui/PageHero.tsx`, `src/components/ui/EmptyState.tsx`, `src/components/ui/Card.tsx`, `src/lib/brand/assets.ts`
- Test: `tests/unit/ui-primitives.test.tsx`

**Interfaces:**
- Produces:
  - `BRAND` in `src/lib/brand/assets.ts`: `{ ufolep: { color, black, white }, ufolep54: { color, black, white }, league: { white, black }, ufostreet: { white, black }, wall: string, brush: string }` (chemins publics `/brand/...`), plus `BRAND_ALT = { ufolep: "UFOLEP", ufolep54: "UFOLEP Meurthe-et-Moselle", structure: "Structure organisatrice" }`.
  - CSS : jeton `--color-paper: #F5F4F0` ; utilitaires `bg-wall` (noir `primary` + `texture-mur.png` répété, taille 420 px), `brush` (fond `pinceau-jaune.png` étiré derrière un mot), `sticker` (ombre décalée 4 px `primary`), `sticker-accent`, `tag-tilt` (rotation −2°) ; utilitaire `panel` redéfini : fond `background`, bord 2 px `primary`, ombre décalée 6 px, sans arrondi ; `body` sur `--color-paper`. `.bg-street` et `.bg-street-dark` restent (alias vers paper / bg-wall).
  - `Button({ variant?: "primary" | "secondary" | "neutral" | "danger", size?: "md" | "lg" })` : primary = `secondary` (jaune) + bord + `sticker` ; secondary = `primary` (noir) + ombre jaune ; neutral = blanc + bord ; danger = `accent` (rouge) + texte blanc + `sticker`. Libellé Bebas, ≥ 44 px, `active:translate` (« s'enfonce »). Ancien `variant="danger"` garde son sens.
  - `buttonClass(variant, size)` exporté pour styliser des `<Link>`.
  - `Field` : libellé Bebas 18 px ; `inputClass` : bord 2 px `primary`, fond blanc, focus `ring-4 ring-secondary`. `YesNo` devient deux gros boutons radio (`role="radiogroup"`, `<input type="radio">` visuellement masqués, valeurs `oui` / `non`, même `name`) — les schémas existants lisent toujours `oui`/`non`.
  - `StatusTag({ status: TournamentStatus })` : libellé `STATUS_LABELS`, styles du § 6.9 (brouillon pointillé, ouvertes jaune, closes noir/jaune, en cours rouge + point, terminé noir, archivé gris), incliné.
  - `StatTile({ value: ReactNode, label: string, tone?: "yellow" | "red" | "dark" })`.
  - `SectionTitle({ children, as?: "h1" | "h2", brush?: ReactNode })` : titre Bebas ; `brush` = mot posé sur le coup de pinceau.
  - `PageHero({ eyebrow?: ReactNode, title: ReactNode, children?, actions? })` : haut de page `bg-wall`, texte blanc.
  - `EmptyState({ title, text, action?: ReactNode })`.
  - `Card({ children, className?, dark?: boolean })` : carte `panel`.

- [ ] **Step 1: Write failing render tests** (même technique que `tests/unit/chart-render.test.tsx` : `renderToStaticMarkup`)
  - `StatusTag` rend « En cours » pour `in_progress` et contient le point ; « Brouillon » pour `draft`.
  - `YesNo name="q" value={true}` rend deux `input[type=radio][name=q]`, `oui` coché, `role="radiogroup"` avec le libellé.
  - `Button variant="danger"` contient la classe de fond `bg-accent` ; `buttonClass("primary","lg")` contient `bg-secondary`.
  - `StatTile value={16} label="Équipes inscrites"` rend `16` et le libellé.
- [ ] **Step 2: Run** `pnpm vitest run tests/unit/ui-primitives.test.tsx` → FAIL (modules absents).
- [ ] **Step 3: Implement** les fichiers ci-dessus ; utiliser `motion-reduce:` pour couper la translation des boutons.
- [ ] **Step 4: Run** le test → PASS ; puis `pnpm test:unit` (corriger les tests existants qui figeaient l'ancien `YesNo` `<select>` en gardant leur intention), `pnpm typecheck`, `pnpm lint`.
- [ ] **Step 5: Commit** `feat(ui): boîte à outils urbaine (primitives et utilitaires)`.

### Task 2: Chrome du site — bandeau, en-tête, bas de page, groupes de routes

**Files:**
- Create: `src/components/theme/LogoBand.tsx`, `src/components/theme/SiteChrome.tsx`, `src/app/(site)/layout.tsx`, `src/app/(tournoi)/t/[slug]/(pages)/layout.tsx`, `src/app/(tournoi)/staff/layout.tsx`, `src/lib/brand/tournament-brand.ts`
- Move (git mv, sans changer les URL) : `src/app/{page.tsx,connexion,demande-acces,auth,admin,espace}` → `src/app/(site)/…` sauf `espace/tournois/[id]` → `src/app/(tournoi)/espace/tournois/[id]` ; `src/app/t/[slug]/*` → `src/app/(tournoi)/t/[slug]/(pages)/*` sauf `ecran` → `src/app/(tournoi)/t/[slug]/ecran` ; `src/app/staff` → `src/app/(tournoi)/staff`.
- Modify: `src/app/layout.tsx` (ne garde que `<html>`, `ProgramTheme`, polices), `src/app/not-found.tsx`, `src/components/theme/SiteHeader.tsx`, `src/components/theme/SiteFooter.tsx`, `src/domain/theme/tokens.ts`, `src/components/admin/ThemeEditor.tsx`, `src/app/(site)/admin/dispositifs/actions.ts`, `src/app/(tournoi)/espace/tournois/[id]/layout.tsx`
- Test: `tests/unit/logo-band.test.tsx`, `tests/unit/theme-contact.test.ts`

**Interfaces:**
- Consumes: `BRAND`, `BRAND_ALT`, `buttonClass` (Task 1).
- Produces:
  - `type StructureLogo = { url: string; alt: string }`.
  - `LogoBand({ structure?: StructureLogo | null, compact?: boolean })`.
  - `SiteChrome({ structure?: StructureLogo | null, signedIn: boolean, children })` : `LogoBand` + `SiteHeader` + `children` + `SiteFooter`.
  - `SiteHeader({ signedIn })` : logo `league.white` seul (plus de `Wordmark`), liens Accueil / Tournois / Mon espace|Se connecter en Bebas, CTA jaune à ombre rouge.
  - `SiteFooter({ contact: ThemeContact | null })` : 4 colonnes + dernière ligne (UFOLEP blanc à gauche, phrase `UFOSTREET League, un dispositif de l'UFOLEP · © <année courante>` centrée, UFOLEP 54 blanc à droite). Colonne « Informations » non rendue (pages inexistantes, § 6.11). Colonne « Contact » rendue seulement si `contact` a au moins un champ.
  - `ThemeTokens.contact?: ThemeContact` avec `type ThemeContact = { name?: string; phone?: string; instagram?: string; facebook?: string }` (chaînes ≤ 120, facultatives) ; validé par `themeTokensSchema` ; édité dans `ThemeEditor` (section « Contact du bas de page ») ; `saveTheme` le lit du formulaire (`contact.name`, `contact.phone`, `contact.instagram`, `contact.facebook`).
  - `loadTournamentBrand(supabase, tournamentId: string): Promise<{ structure: StructureLogo | null }>` dans `tournament-brand.ts` (lit `structure_logo_path`, `structure_name` — colonnes créées en Task 3 ; tant qu'elles n'existent pas, la tâche 2 implémente la fonction avec la sélection prévue et un repli `null` sur erreur).
- Écran géant : `src/app/(tournoi)/t/[slug]/ecran/layout.tsx` rend `LogoBand compact` seulement (pas d'en-tête ni de bas de page).

- [ ] **Step 1: Failing tests**
  - `LogoBand` sans structure : 2 `<img>` (alts « UFOLEP », « UFOLEP Meurthe-et-Moselle ») ; avec structure `{url:"/x.png", alt:"Ligue"}` : 3 `<img>`, l'image centrale a l'alt « Ligue » ; racine `print:hidden`.
  - `SiteFooter` : contient « Fais vivre le ballon », la phrase de copyright avec l'année courante, deux images UFOLEP ; sans `contact`, pas de titre « Contact » ; ne contient pas « Mentions légales ».
  - `validateTheme` accepte `contact: { phone: "03 83 28 70 28" }` et refuse un champ de 121 caractères.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Lire d'abord `node_modules/next/dist/docs/` (route groups, layouts, not-found) ; déplacer avec `git mv` ; les imports relatifs vers `@/app/...` (ex. `@/app/connexion/actions`) deviennent `@/app/(site)/connexion/actions` — corriger tous les imports cassés (`pnpm typecheck` les liste). Les layouts `(site)`, `(tournoi)/t/[slug]/(pages)`, `(tournoi)/staff` et `(tournoi)/espace/tournois/[id]` rendent `SiteChrome` (les trois derniers avec la structure du tournoi : par slug, par session staff — `null` si pas de session —, par id). `not-found.tsx` rend `SiteChrome` sans structure. Le seed du thème (migration existante) n'est pas modifié : le contact se saisit dans l'administration.
- [ ] **Step 4: Run** tests unitaires, typecheck, lint, puis `pnpm build` (vérifie qu'aucune URL ne change : la liste des routes de la sortie doit être identique à celle d'avant, hors groupes), puis e2e `tests/e2e/public-schedule.spec.ts tests/e2e/access-flow.spec.ts tests/e2e/mobile.spec.ts`.
- [ ] **Step 5: Commit** `feat(theme): bandeau de logos, en-tête et bas de page, groupes de routes`.

### Task 3: Base — visuels du tournoi, bucket, suppression élargie

**Files:**
- Create: `supabase/migrations/20261229002400_tournament_visuals.sql`
- Modify: `src/lib/tournaments/access.ts` (`TOURNAMENT_COLUMNS` + type), `src/lib/tournaments/errors.ts`
- Test: `tests/db/tournament-visuals.test.ts`

**Interfaces:**
- Produces (SQL) :
  - Colonnes `tournaments.structure_logo_path text`, `structure_name text check (structure_name is null or char_length(structure_name) between 1 and 120)`, `poster_image_path text`, `poster_pdf_path text`, contrainte `poster_pdf_path is null or poster_image_path is not null`. `grant select (...)` à `anon` (comme `site_plan_path`).
  - `set_tournament_structure(p_tournament_id uuid, p_logo_path text, p_name text) returns void` et `set_tournament_poster(p_tournament_id uuid, p_image_path text, p_pdf_path text) returns void` : `security definer`, refus `FORBIDDEN` sans `can_manage_tournament`, `TOURNAMENT_ARCHIVED` si archivé, `INVALID_PATH` si un chemin non nul ne commence pas par `<id>/` ou contient `..` ; `null` efface. Modèle : `set_site_plan` (migration `20261209000950_site_plan.sql`).
  - Bucket `tournament-assets` : `allowed_mime_types` += `application/pdf`, `file_size_limit = 10485760` (update, pas insert).
  - `tournaments_delete_guard` : autorise `draft`, `registration_open`, `registration_closed` ; sinon `TOURNAMENT_STARTED` (nouveau code ; l'ancien `TOURNAMENT_NOT_DRAFT` disparaît — chercher ses usages).
  - `duplicate_tournament` : recopie `structure_name` (pas les chemins de fichiers : la copie du fichier est faite par l'action, Task 5).
- `errors.ts` : messages français pour `TOURNAMENT_ARCHIVED`, `INVALID_PATH`, `TOURNAMENT_STARTED` (« Ce tournoi a commencé : il ne peut plus être supprimé. Vous pouvez l'archiver. »).

- [ ] **Step 1: Failing db tests** (`tests/db/harness.ts`) : un chargé du comité règle structure + affiche ; un autre comité → `FORBIDDEN` ; tournoi archivé → `TOURNAMENT_ARCHIVED` ; chemin `autre-id/logo.png` → `INVALID_PATH` ; `pdf` sans image → refus (contrainte) ; `anon` lit les 4 colonnes ; suppression OK en `registration_open`, refus `TOURNAMENT_STARTED` en `in_progress` ; duplication recopie `structure_name`.
- [ ] **Step 2: Run** `pnpm test:db` → FAIL.
- [ ] **Step 3: Implement** la migration.
- [ ] **Step 4: Run** `pnpm test:db` → PASS (et les tests db existants de suppression mis à jour pour le nouveau code).
- [ ] **Step 5: Commit** `feat(db): logo de structure, affiche, suppression avant le début`.

### Task 4: Préparation des fichiers dans le navigateur

**Files:**
- Create: `src/lib/visuals/prepare.ts`, `src/lib/visuals/pdf-poster.ts`, `src/lib/visuals/paths.ts`
- Modify: `package.json` (ajout `pdfjs-dist`)
- Test: `tests/unit/visuals-prepare.test.ts`

**Interfaces:**
- Produces:
  - `LOGO_MAX_WIDTH = 600`, `POSTER_MAX_HEIGHT = 1600`, `IMAGE_MAX_BYTES = 1048576`, `POSTER_PDF_MAX_BYTES = 10485760`.
  - `checkVisualInput(file: { type: string; size: number }, kind: "logo" | "poster"): { ok: true; source: "image" | "pdf" } | { ok: false; message: string }` — logo : PNG/JPEG/WebP ; affiche : + `application/pdf` ≤ 10 Mo ; SVG et le reste refusés avec un message français.
  - `fitWithin(w: number, h: number, maxW: number | null, maxH: number | null): { width: number; height: number }` (jamais d'agrandissement).
  - `prepareLogo(file: File): Promise<Blob>` (PNG, ≤ 600 px de large ; si > 1 Mo, réduit encore par paliers de 0,8) ; `preparePosterImage(file: File | Blob): Promise<Blob>` (WebP qualité 0,85 puis paliers jusqu'à ≤ 1 Mo). Canvas / `createImageBitmap`.
  - `renderPdfFirstPage(file: File): Promise<Blob>` dans `pdf-poster.ts` : `pdfjs-dist` importé dynamiquement, worker servi depuis le paquet (suivre la doc pdfjs pour bundlers), page 1 uniquement, puis `preparePosterImage` ; PDF protégé/illisible → `Error("PDF_UNREADABLE")`.
  - `visualPath(tournamentId: string, kind: "logo" | "poster-image" | "poster-pdf", now: number): string` → `<id>/logo-<now>.png`, `<id>/affiche-<now>.webp`, `<id>/affiche-<now>.pdf`.
  - `visualPublicUrl(base: string | undefined, path: string | null): string | null` (même forme que `sitePlanPublicUrl`).

- [ ] **Step 1: Failing tests** : `checkVisualInput({type:"image/svg+xml",size:10},"logo").ok === false` ; PDF de 10 485 761 octets refusé ; PDF accepté pour `poster`, refusé pour `logo` ; `fitWithin(2000,1000,600,null)` → `{600,300}` ; `fitWithin(300,100,600,null)` → `{300,100}` ; `fitWithin(1200,3200,null,1600)` → `{600,1600}` ; `visualPath("abc","poster-pdf",5)` → `abc/affiche-5.pdf`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** (`pnpm add pdfjs-dist`). **Step 4: Run** → PASS + typecheck/lint/build (vérifier que pdfjs n'entre pas dans le bundle serveur ni dans les pages publiques : import dynamique seulement).
- [ ] **Step 5: Commit** `feat(visuals): préparation des logos et affiches dans le navigateur`.

### Task 5: Saisie du logo et de l'affiche (Infos, duplication)

**Files:**
- Create: `src/components/visuals/VisualsEditor.tsx` (client), `src/app/(tournoi)/espace/tournois/[id]/visuals-actions.ts`
- Modify: `src/app/(tournoi)/espace/tournois/[id]/infos/page.tsx`, `src/app/(site)/espace/tournois/actions.ts` (duplication)
- Test: `tests/unit/visuals-actions.test.ts`, e2e `tests/e2e/visuals.spec.ts` (nouveau)

**Interfaces:**
- Consumes: Task 3 (RPC), Task 4 (préparation, chemins).
- Produces:
  - Actions serveur : `saveStructure(tournamentId: string, input: { logoPath: string | null; name: string | null }): Promise<{ ok: true } | { ok: false; message: string }>` et `savePoster(tournamentId: string, input: { imagePath: string | null; pdfPath: string | null })` : `requireTournamentManager`, RPC, puis suppression best-effort des anciens fichiers du dossier du tournoi (modèle `uploadSitePlan`), `revalidatePath` des pages du tournoi et de `/`.
  - `VisualsEditor({ tournamentId, structureName, logoUrl, posterUrl, posterPdfUrl, readOnly })` : deux zones de dépôt (glisser-déposer + bouton « Choisir un fichier »), aperçu, « Remplacer », « Retirer » ; champ « Nom de la structure » (120 max) ; envoi navigateur → `createBrowserSupabase().storage.from("tournament-assets").upload(path, blob)` puis action ; en cas d'échec de l'action, suppression du fichier envoyé. `readOnly` (archivé) : aperçus seuls.
  - `prepareAndUpload(tournamentId, kind, file): Promise<{ imagePath: string; pdfPath: string | null } | { error: string }>` exporté du composant (réutilisé par la création, Task 9).
  - Duplication : après `duplicate_tournament`, si la source a un logo, `storage.copy(source, visualPath(newId,"logo",Date.now()))` puis `saveStructure` ; échec de copie = tournoi dupliqué sans logo + message.

- [ ] **Step 1: Failing unit tests** (actions avec client Supabase simulé, comme `tests/unit/closure-fetch.test.ts`) : chemin d'un autre tournoi → message d'erreur sans appel RPC ; succès → RPC appelée avec les bons paramètres et ancien fichier supprimé ; erreur RPC `TOURNAMENT_ARCHIVED` → message français.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.**
- [ ] **Step 4: e2e** `tests/e2e/visuals.spec.ts` : le chargé dépose un PNG (fixture `tests/e2e/fixtures/logo.png`, à créer, 1200×400) et une affiche PDF d'une page (fixture `affiche.pdf`, à créer) dans Infos ; la page publique montre le logo dans le bandeau et l'affiche ; « Retirer » le logo le fait disparaître ; un fichier `.svg` affiche le message de refus. Puis unit/typecheck/lint.
- [ ] **Step 5: Commit** `feat(visuals): logo de structure et affiche du tournoi`.

### Task 6: Suppression d'un tournoi

**Files:**
- Create: `src/components/espace/DeleteTournament.tsx` (client)
- Modify: `src/app/(tournoi)/espace/tournois/[id]/actions.ts`, `src/app/(tournoi)/espace/tournois/[id]/infos/page.tsx`, `src/app/(site)/espace/page.tsx` (message « Tournoi supprimé » via `?supprime=1`)
- Test: `tests/unit/delete-tournament.test.ts`, e2e ajouté à `tests/e2e/tournament-flow.spec.ts`

**Interfaces:**
- Produces: `deleteTournament(tournamentId: string, confirmName: string): Promise<{ ok: false; message: string } | never>` : `requireTournamentManager` ; `confirmName.trim() !== tournament.name` → « Le nom saisi ne correspond pas. » ; lit les chemins de fichiers (plan, logo, affiche image/pdf), `delete` du tournoi (la base applique le garde-fou), puis suppression best-effort des fichiers du dossier `<id>/` ; `redirect("/espace?supprime=1")`.
- `DeleteTournament({ tournamentId, name, status, teamCount, playerCount })` : rendu seulement pour les trois statuts autorisés ; bouton `danger` « Supprimer le tournoi » ; fenêtre `<dialog>` : « N équipes et M joueur·ses inscrits seront supprimés. Les équipes ne sont pas prévenues automatiquement. », champ « Retapez le nom du tournoi », bouton final désactivé tant que le nom ne correspond pas.

- [ ] **Step 1: Failing unit tests** : nom différent → message, aucun `delete` ; `delete` renvoie `TOURNAMENT_STARTED` → message français, aucun fichier supprimé ; succès → fichiers du dossier supprimés et redirection.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.**
- [ ] **Step 4: e2e** : créer un brouillon, le supprimer en retapant son nom, retour à Mon espace avec « Tournoi supprimé » ; sur un tournoi `in_progress`, le bouton n'existe pas. Puis unit/typecheck/lint.
- [ ] **Step 5: Commit** `feat(espace): suppression d'un tournoi avant son début`.

### Task 7: Badges de fidélité animés

**Files:**
- Modify: `src/lib/loyalty/badges.ts`, `src/components/loyalty/LoyaltyBadge.tsx`, `src/components/loyalty/OtherCommitteeBadge.tsx`
- Test: `tests/unit/loyalty-badges.test.ts`, `tests/unit/loyalty-badge-render.test.tsx`

**Interfaces:**
- Produces: `LOYALTY_TIERS = [1, 2, 3, 4, 5, 7, 10] as const` ; `loyaltyTier(12) === 10`, `loyaltyTier(9) === 7`. `LoyaltyBadge({ tier, size = 28 })` rend **deux** SVG : animé (classe `motion-reduce:hidden print:hidden`) et fixe (`hidden motion-reduce:block print:block`), même `aria-label` porté par un conteneur `role="img"` (les SVG sont `aria-hidden`). Dessin selon le tableau § 6.6 et `docs/superpowers/specs/module-7-maquettes/Badge.dc.html` (orbites inclinées, moitié arrière découpée derrière le badge et plus pâle, `animateMotion`). Ids SVG via `useId`.
- `OtherCommitteeBadge` : étiquette noire bordée de jaune, épingle jaune, Bebas, `tag-tilt`.

- [ ] **Step 1: Failing tests** : tiers et bornes ci-dessus ; `loyaltyTier(15)` → 10 ; rendu palier 1 : aucune `animateMotion` dans le SVG fixe et aucune étoile d'orbite ; palier 3 : 1 étoile d'orbite (×2 moitiés) ; palier 10 : 7 étoiles ; le SVG fixe ne contient ni `animate` ni `animateMotion`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS + typecheck/lint.
- [ ] **Step 5: Commit** `feat(loyalty): badges animés aux couleurs UFOSTREET (paliers 1 à 10)`.

### Task 8: Mon espace — tableau de bord

**Files:**
- Create: `src/lib/tournaments/preparation.ts`, `src/lib/espace/dashboard.ts`, `src/components/espace/TournamentCard.tsx`, `src/components/espace/TodoList.tsx`, `src/components/espace/PrepSteps.tsx`
- Modify: `src/app/(site)/espace/page.tsx`, `src/app/(site)/espace/tournois/page.tsx`, `src/app/(tournoi)/espace/tournois/[id]/layout.tsx` (utilise `loadPreparation`)
- Test: `tests/unit/espace-dashboard.test.ts`, `tests/unit/preparation.test.ts`

**Interfaces:**
- Produces:
  - `type PrepStep = { key: "categories" | "workshops" | "format" | "registration" | "schedule"; label: string; href: string; done: boolean }` ; libellés courts : « Catégories », « Ateliers », « Format », « Inscriptions », « Planning publié » ; `loadPreparation(supabase, tournament: TournamentRow): Promise<PrepStep[]>` (logique actuelle du layout, déplacée telle quelle) ; `nextStep(steps): PrepStep | null`.
  - `PrepSteps({ tournamentId, steps })` : rangée de 5 étapes (fait = rond jaune ✓, à faire = rond pointillé numéroté, lien vers l'onglet) ; texte « (fait) » / « (à faire) » en `sr-only`.
  - `type TodoItem = { kind: "pending_registrations" | "publish_schedule" | "confirm_qualification"; tournamentId: string; tournamentName: string; count?: number; href: string }` ; `buildTodos(facts: TournamentFacts[]): TodoItem[]` (pur) avec `TournamentFacts = { id, name, status, pendingTeams: number, scheduleDone: boolean, qualificationPending: boolean }` : `pending_registrations` si `pendingTeams > 0` ; `publish_schedule` si statut ∈ {registration_open, registration_closed} et planning non publié ; `confirm_qualification` si `qualificationPending` (même source que l'archivage suspendu, `src/lib/tournaments/archive.ts`).
  - Page Mon espace (chargé) : `PageHero` « Bonjour <prénom> », étiquette rôle + comité, boutons « + Créer un tournoi », « Tableau de saison » ; 4 `StatTile` (tournois de la saison, équipes inscrites, inscriptions à valider, jeunes touchés — les trois issus de `season_stats` appelé côté serveur avec les paramètres que `SeasonDashboard` utilise pour la saison courante et le comité de l'utilisateur ; « inscriptions à valider » = somme des `pendingTeams`) ; « Mes tournois » (`SectionTitle brush`) avec filtres À venir / Terminés / Archivés (paramètre d'URL `?vue=`) ; `TournamentCard` (affiche ou logo UFOSTREET sur fond `bg-wall`, date en grand, `StatusTag`, barre n/5, prochaine étape, liens Ouvrir / Page publique, duplication conservée) ; `TodoList` ; bloc « Votre saison » (filles, QPV, fidèles, barres). Sans tournoi : `EmptyState` avec « Créer un tournoi ». Un·e architecte voit en plus un bloc « Administration » (liens actuels). Demandeur sans rôle : message actuel dans le nouvel habillage. « Se déconnecter » conservé.
  - `/espace/tournois` réutilise `TournamentCard` (grille) au lieu du tableau.

- [ ] **Step 1: Failing tests** : `buildTodos` (3 cas + aucun pour un brouillon sans équipe en attente + aucun `publish_schedule` si `scheduleDone`) ; `nextStep` renvoie la première étape non faite, `null` si tout est fait.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.**
- [ ] **Step 4: Run** unit/typecheck/lint + e2e `tests/e2e/tournament-flow.spec.ts tests/e2e/season.spec.ts` (adapter les sélecteurs qui visaient l'ancien tableau, sans retirer d'assertion).
- [ ] **Step 5: Commit** `feat(espace): tableau de bord du chargé`.

### Task 9: Création de tournoi refaite

**Files:**
- Modify: `src/app/(site)/espace/tournois/nouveau/page.tsx`, `src/app/(site)/espace/tournois/actions.ts`
- Create: `src/components/espace/CreateTournamentForm.tsx` (client), `src/components/espace/TournamentPreviewCard.tsx`
- Test: `tests/unit/create-tournament-form.test.tsx`, e2e dans `tests/e2e/visuals.spec.ts`

**Interfaces:**
- Consumes: `prepareAndUpload`, `saveStructure`, `savePoster` (Task 5), primitives (Task 1).
- Produces: action `createTournament` renvoie `{ ok: true; id: string } | { ok: false; errors: string[] }` au lieu de rediriger (adapter ses appelants/tests). Le formulaire client : 4 blocs numérotés (01 L'événement : nom, type d'événement en 4 gros boutons radio — libellés de `EVENT_TYPE_OPTIONS` —, description ; 02 Dates et lieu ; 03 Visuels : zones de dépôt logo/affiche + nom de la structure ; 04 Finale nationale : `YesNo`) ; colonne droite `TournamentPreviewCard` mise à jour en direct (nom, date, lieu, affiche ou logo UFOSTREET). À l'envoi : création → si fichiers, `prepareAndUpload` + actions → `router.push(/espace/tournois/<id>/infos)` ; échec des fichiers : redirection quand même avec `?visuels=echec` et message « Le tournoi est créé, mais l'envoi des visuels a échoué : réessayez ici. ».

- [ ] **Step 1: Failing test** : rendu serveur du formulaire contient les 4 titres « L'événement », « Dates et lieu », « Visuels », « Finale nationale » et 4 radios `event_type`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.**
- [ ] **Step 4: e2e** : création avec logo → arrivée sur Infos, logo visible dans le bandeau. Adapter `tests/e2e/helpers.ts` / specs qui créent des tournois (sélecteurs du type d'événement : radios au lieu du `<select>`). Puis unit/typecheck/lint.
- [ ] **Step 5: Commit** `feat(espace): création de tournoi en 4 blocs avec aperçu`.

### Task 10: Espace d'un tournoi — haut de page, onglets, équipes

**Files:**
- Modify: `src/app/(tournoi)/espace/tournois/[id]/layout.tsx`, `src/components/espace/TournamentTabs.tsx`, `src/app/(tournoi)/espace/tournois/[id]/equipes/page.tsx`, `src/components/espace/TeamStatusButtons.tsx`, `src/app/(tournoi)/espace/tournois/[id]/equipes/[teamId]/page.tsx`
- Test: e2e existants

**Interfaces:**
- Consumes: `PrepSteps`, `loadPreparation` (Task 8), `StatusTag`, `PageHero` (Task 1), `loadTournamentBrand` (Task 2), `visualPublicUrl` (Task 4).
- Produces: haut de page `bg-wall` pleine largeur (plus de `panel` étroit) : lien « ← Mes tournois », affiche inclinée (si présente), logo `ufostreet.white`, `StatusTag`, nom en grand, résumé (lieu · catégories · équipes), boutons « Page publique » et « Table de marque » ; `TournamentTabs` sur la bande noire, actif en bloc jaune (`aria-current="page"` conservé) ; `PrepSteps` sous le haut de page ; contenu sur `paper`, largeur max 6xl. Équipes : cartes (numéro en grand sur fond `bg-wall`, nom, `StatusTag` équipe, méta, badges, boutons d'action `TeamStatusButtons` restylés — mêmes libellés), filtres catégorie/statut en pastilles (liens d'URL, même paramètres que le filtre actuel). Impression : chrome, onglets, parcours masqués ; liste lisible.

- [ ] **Step 1:** Implement (pas de nouvelle logique ; garder libellés et rôles).
- [ ] **Step 2: Run** e2e `tests/e2e/tournament-flow.spec.ts tests/e2e/play-groups.spec.ts tests/e2e/closure.spec.ts` (+ typecheck/lint/unit).
- [ ] **Step 3: Vérification visuelle** : capture Playwright 1280 px et 390 px de `/espace/tournois/<id>/equipes` comparée à `module-7-maquettes/TournoiCharge.dc.html` ; corriger les écarts manifestes.
- [ ] **Step 4: Commit** `feat(espace): haut de page, onglets et équipes du tournoi`.

### Task 11: Autres onglets du chargé

**Files:**
- Modify: pages et composants des onglets `infos`, `categories`, `ateliers`, `format`, `inscriptions`, `planning`, `plan`, `staff`, `resultats`, `statistiques`, `qr` sous `src/app/(tournoi)/espace/tournois/[id]/` et leurs composants dans `src/components/{espace,categories,schedule,site-plan,closure,stats,finals,registration,results}`
- Test: e2e existants

**Interfaces:**
- Consumes: primitives (Task 1).
- Produces: chaque onglet découpé en `Card` avec `SectionTitle` ; formulaires sur `Field`/`inputClass`/`YesNo` ; actions sur `Button` ; listes de documents PDF en boutons `neutral` regroupés ; chiffres en `StatTile` ; `EmptyState` là où une liste peut être vide (« Aucune catégorie pour l'instant » + bouton…). Graphiques (`src/components/stats/*`, géométrie inchangée) : barres jaunes/noires cerclées, valeurs Bebas. Grille de rotation et table de marque : seulement couleurs/typo (pas de changement de structure). Aucun changement de logique.

- [ ] **Step 1:** Implement onglet par onglet ; commit intermédiaire possible par groupe d'onglets.
- [ ] **Step 2: Run** e2e `schedule.spec.ts schedule-rest.spec.ts results.spec.ts finals.spec.ts statistics.spec.ts live.spec.ts closure.spec.ts` + unit (`chart-render`) + typecheck/lint.
- [ ] **Step 3: Vérification visuelle** : captures 1280 px des onglets Infos, Format, Planning, Résultats, Statistiques ; plus aucun fond gris uni ni bouton non stylé.
- [ ] **Step 4: Commit** `feat(espace): habillage des onglets du tournoi`.

### Task 12: Pages publiques d'un tournoi et accueil

**Files:**
- Modify: `src/app/(tournoi)/t/[slug]/(pages)/page.tsx` et sous-pages (`planning`, `classement`, `finale`, `equipe/[numero]`, `atelier/[id]`, `statistiques`, `inscription`), `src/app/(site)/page.tsx` (cartes des tournois), composants `src/components/{public-schedule,results,finals,live,registration}` utilisés par ces pages
- Create: `src/components/public/TournamentHero.tsx`, `src/components/public/TournamentNav.tsx`, `src/lib/visuals/fallback-photo.ts`
- Test: `tests/unit/fallback-photo.test.ts`, e2e existants

**Interfaces:**
- Consumes: `visualPublicUrl` (Task 4), primitives (Task 1), `programAssetUrl` + `heroImages` du thème.
- Produces:
  - `fallbackPhoto(tournamentId: string, heroImages: string[]): string | null` : choix stable (somme des codes de caractères de l'id modulo la longueur) ; `null` si aucune photo.
  - `TournamentHero({ tournament, posterUrl, posterPdfUrl, teamCount, registrationOpen })` : logo `ufostreet.white` (120 px), ville/nom en très grand, date et lieu en étiquettes inclinées, description, bouton « Inscrire mon équipe » (si inscriptions ouvertes, lien existant), compteur d'équipes, affiche inclinée cliquable (ouvre l'image en grand dans un nouvel onglet) + « Télécharger l'affiche (PDF) » si PDF.
  - `TournamentNav({ slug, current })` : bande jaune, rubriques Le tournoi / Planning / Classement / Statistiques / Plan du site (n'afficher que celles qui existent pour ce tournoi, selon les liens actuels de la page).
  - Classement : tableau habillé (en-tête noir, 1er surligné jaune pâle, rang en Bebas).
  - `generateMetadata` de la page publique : `openGraph.images = [posterUrl]` si affiche, sinon `/brand/ufostreet-noir.png`.
  - Accueil : section Tournois en cartes (affiche, sinon `fallbackPhoto`, sinon logo UFOSTREET sur `bg-wall`) ; reste de l'accueil inchangé hors primitives.

- [ ] **Step 1: Failing test** `fallbackPhoto` : même id → même photo ; liste vide → `null`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.**
- [ ] **Step 4: Run** e2e `public-schedule.spec.ts embeds.spec.ts results.spec.ts statistics.spec.ts mobile.spec.ts` + unit/typecheck/lint ; capture 1440 px et 390 px de la page publique comparée à `Public.dc.html`.
- [ ] **Step 5: Commit** `feat(public): page du tournoi, rubriques, classement, cartes de l'accueil`.

### Task 13: Saison, administration, connexion, staff, écran, pages d'erreur

**Files:**
- Modify: `src/app/(site)/espace/saison/**`, `src/components/season/**`, `src/app/(site)/admin/**` (layout + menu latéral + pages), `src/components/admin/**`, `src/app/(site)/connexion/**`, `src/app/(site)/demande-acces/**`, `src/app/(site)/auth/**` (pages visibles), `src/app/(tournoi)/staff/**`, `src/components/screen/**` (couleurs/typo seulement), `src/app/not-found.tsx`, éventuels `error.tsx`, `src/components/ui/Flash.tsx`
- Test: e2e existants

**Interfaces:**
- Consumes: primitives (Task 1).
- Produces: même habillage que les tâches 8–12 : `PageHero` en haut de chaque page générale (titre de la page — pas de second logo League), `Card`/`StatTile`/graphiques restylés pour la saison, menu d'administration en colonne noire `bg-wall` (actif jaune), formulaires de connexion/demande d'accès en `Card` centrée, `Flash` (succès jaune, erreur rouge, Bebas), page introuvable avec `EmptyState` et bouton « Retour à l'accueil ». Écran géant : palette et Bebas, logo `ufostreet.white` dans son titre.

- [ ] **Step 1:** Implement.
- [ ] **Step 2: Run** e2e `access-flow.spec.ts admin-guard.spec.ts season.spec.ts live.spec.ts` + unit/typecheck/lint ; captures 1280 px de `/espace/saison`, `/admin/utilisateurs`, `/connexion`, page 404.
- [ ] **Step 3: Commit** `feat(theme): habillage saison, administration, connexion, staff, écran`.

### Task 14: PDF habillés

**Files:**
- Modify: `src/lib/pdf/common.ts`, `src/lib/pdf/load-pdfmake.ts`, `src/lib/pdf/{team-sheets,workshop-sheets,global-grid,registration-form,palmares,bilan}.ts`, appelants (`src/components/pdf/PdfButton.tsx`, `src/components/closure/ExportButtons.tsx`, `src/components/stats/ManagerStats.tsx`, pages qui construisent `PdfTournament`)
- Test: `tests/unit/pdf-brand.test.ts` (+ tests PDF existants mis à jour)

**Interfaces:**
- Produces:
  - `PdfTournament` gagne `structureLogoUrl?: string | null`.
  - `pdfImages(origin: string, structureLogoUrl?: string | null): Record<string, string>` → clés `ufolep`, `ufolep54`, `ufostreet`, `league` (versions couleur/noir), `structure` si fourni.
  - `brandHeader(tournament: PdfTournament, title: string): Content` : rangée 3 colonnes (UFOLEP 30 pt de haut à gauche, structure 54 pt centrée si présente, UFOLEP 54 38 pt à droite), trait jaune `#FFD400` 3 pt (`canvas`), ligne titre (logo UFOSTREET noir 36 pt, titre Bebas + méta, logo League noir 22 pt à droite).
  - `footer(versionLabel, tournamentName)` : « Fais vivre le ballon » (Bebas 11) à gauche, `versionLabel · tournamentName` au centre (8 pt), `page X/Y` à droite.
  - `baseDoc` ajoute `images: pdfImages(...)` et place `brandHeader` en tête de chaque document (ou de chaque fiche quand le document a un saut de page par équipe/atelier). En-têtes de tableaux : `FILL_HEADER` devient `#FFD400` (lisible en gris en N&B, le texte reste noir gras).
  - `loadPdfMake` : `setUrlAccessPolicy` autorise aussi `${origin}/brand/` et l'URL publique du bucket `tournament-assets` (`${NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/tournament-assets/`).
  - Logo de structure introuvable : le document est regénéré sans l'image (attraper l'erreur pdfmake, retirer `structure`, recommencer une fois).

- [ ] **Step 1: Failing tests** : `brandHeader` sans structure ne référence pas l'image `structure` ; avec, la référence ; `footer(...)(1,3)` contient « Fais vivre le ballon » et « page 1/3 » ; `pdfImages("https://o")` contient `https://o/brand/ufolep-couleur.png`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** unit + e2e `closure.spec.ts statistics.spec.ts schedule.spec.ts` (téléchargements PDF) + typecheck/lint ; ouvrir un PDF généré et vérifier visuellement l'en-tête.
- [ ] **Step 5: Commit** `feat(pdf): en-tête de logos, pied « Fais vivre le ballon », touche jaune`.

### Task 15: Exports Excel habillés

**Files:**
- Create: `src/lib/excel/brand.ts`
- Modify: `src/lib/closure/excel.ts`, `src/lib/season/excel.ts`, `src/lib/registration/excel-template-workbook.ts`, appelants (`src/components/closure/ExportButtons.tsx`, `src/components/closure/NationalQualification.tsx`, `src/components/season/SeasonDashboard.tsx`)
- Test: `tests/unit/excel-brand.test.ts` (+ `closure-excel`, `excel-template-workbook` mis à jour)

**Interfaces:**
- Produces:
  - `type ExcelBrand = { ufolep: ArrayBuffer; ufolep54: ArrayBuffer; structure: ArrayBuffer | null }` ; `loadExcelBrand(origin: string, structureLogoUrl?: string | null): Promise<ExcelBrand | null>` (fetch ; échec → `null` ou `structure: null`).
  - `addBrandTitle(wb, sheet, brand: ExcelBrand | null, title: string): number` : ligne 1 hauteur 48 avec images (UFOLEP colonne A, structure au centre, UFOLEP 54 à droite) si `brand`, ligne 2 titre (gras 14, Bebas non garanti → police par défaut), ligne 3 vide ; renvoie le numéro de la prochaine ligne.
  - `styleHeaderRow(row)` : fond `FFFFD400`, texte noir gras, bordure fine.
  - `resultsWorkbook`, `participantsWorkbook`, `qualifiedWorkbook`, `seasonWorkbook` acceptent `brand?: ExcelBrand | null` en dernier paramètre et utilisent `addBrandTitle` + `styleHeaderRow` ; colonnes et données inchangées ; volets figés décalés sous l'en-tête.
  - Modèle d'import (`excel-template-workbook.ts`) : seule la ligne d'en-têtes reçoit `styleHeaderRow` ; aucune ligne ajoutée ; `tests/unit/excel-template.test.ts` (import) doit rester vert sans modification.

- [ ] **Step 1: Failing tests** : `addBrandTitle(wb, sheet, null, "Résultats")` renvoie 4 et écrit « Résultats » en A2 ; avec `brand`, `wb.getImages()` (ou `sheet.getImages()`) en compte 2 sans structure, 3 avec ; la ligne d'en-têtes de `participantsWorkbook` a le fond `FFFFD400`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** unit + e2e `closure.spec.ts season.spec.ts` + typecheck/lint.
- [ ] **Step 5: Commit** `feat(excel): en-tête de logos et colonnes noir sur jaune`.

### Task 16: Passe finale — cohérence, accessibilité, impression

**Files:**
- Modify: au besoin, toute page restée hors charte ; `docs/superpowers/specs/2026-11-30-plateforme-tournois-ufostreet-design.md` (§ 17 : renvoi vers la spec du module 7 et mention « fait »).
- Test: `tests/e2e/visual-tour.spec.ts` (nouveau)

**Interfaces:**
- Produces: `visual-tour.spec.ts` : parcourt les pages clés (accueil, page publique, classement, connexion, Mon espace, création, équipes, saison, admin) à 1280 px et 320 px ; vérifie l'absence de défilement horizontal (`document.documentElement.scrollWidth <= innerWidth`), la présence des deux logos UFOLEP dans le bandeau et du bas de page ; en émulation `print`, bandeau/en-tête/bas de page invisibles ; en `reducedMotion: "reduce"`, aucun SVG animé de badge visible.

- [ ] **Step 1: Write** `visual-tour.spec.ts` → **Run** → corriger ce qui échoue.
- [ ] **Step 2: Run** la suite complète : `pnpm typecheck && pnpm lint && pnpm test:unit && pnpm test:db && pnpm test:e2e`.
- [ ] **Step 3:** `grep -rn "bg-surface\|border-muted" src` : remplacer les restes de l'ancien style là où ils produisent un fond gris uni.
- [ ] **Step 4: Commit** `test(e2e): tour visuel du module 7 ; finitions`.
