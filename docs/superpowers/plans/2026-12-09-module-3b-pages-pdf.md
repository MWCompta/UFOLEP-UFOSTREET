# Module 3b — Plan du site, pages publiques avec QR, PDF — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Le jour J, équipes, animateur·rices et table de marque trouvent où aller et quand, sur téléphone (pages publiques avec QR) et sur papier (PDF A4), à partir du planning publié au module 3a ; le chargé place les ateliers sur un plan du site.

**Architecture:** Tout se lit dans l'instantané publié (`public_schedule`, `staff_schedule`) ou, pour les PDF du chargé, dans le brouillon courant passé par `buildSnapshot` (version absente → « BROUILLON »). Des fonctions pures (`src/lib/schedule/views.ts`) transforment l'instantané en vues (grille, parcours d'équipe, fiche d'atelier) ; pages et PDF consomment les mêmes vues. Le plan du site vit dans une nouvelle migration (image dans un bucket public, positions sur `workshops`, lecture publique par RPC). Les PDF sont fabriqués dans le navigateur avec une bibliothèque chargée à la demande.

**Tech Stack:** Next.js 16 (lire `node_modules/next/dist/docs/` avant tout code Next), React 19, TypeScript, Tailwind 4, zod 4, Supabase (RLS, storage), `qrcode` (déjà présent), `pdfmake` (nouvelle dépendance, chargée par `import()` dans le navigateur seulement), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-03-module-3-rotations-pdf-design.md` (§5 « 3b », §6.5–6.7, §7) ; module 3a livré (`docs/superpowers/plans/2026-12-03-module-3a-rotations.md`).

## Global Constraints

- Cloudflare Workers gratuit : 10 ms de calcul par requête. Aucun PDF, aucune génération lourde côté serveur ; les pages publiques font une lecture RPC et une mise en forme linéaire (pas de validation zod profonde au-delà du schéma de `published.ts`).
- Migrations ≤ `20261205000900` en production : ne jamais les modifier. Nouvelle migration `20261209000950_site_plan.sql`.
- Conventions base : RLS partout, droits explicites (`revoke all` puis `grant`), fonctions `security definer set search_path = ''`, erreurs `P0001` message = code, traduites dans `src/lib/tournaments/errors.ts`, audit sans donnée personnelle.
- Pages et PDF : **aucune donnée de joueur·se** ; seulement numéros et noms d'équipes, catégories, ateliers, terrains, horaires. Les prénoms d'éducateur·rices ne sont **jamais publics** (fiche d'atelier imprimée par le chargé seulement).
- Visible seulement si le planning est publié et le tournoi non brouillon ; sinon « Planning pas encore publié ».
- Heures affichées en heure de Paris (les ISO de l'instantané portent déjà le décalage : `iso.slice(11, 16)`).
- Image du plan : png/jpeg/webp, ≤ 2 Mo (`2 * 1024 * 1024`), signature vérifiée (`hasImageSignature` de `src/lib/admin/logo.ts`).
- Pied de page des PDF : « Planning version N du JJ/MM/AAAA HH:MM » (ou « BROUILLON ») + nom du tournoi ; numéros de page. Polices du thème avec accents, lisible en noir et blanc.
- Mobile d'abord pour les pages publiques : pas de défilement horizontal de page (la grille défile seule).
- Interface en français, accessible (boutons, libellés, texte et pas seulement la couleur).

## Review Focus

1. **Équipe ou atelier inconnu** (numéro absent de l'instantané, atelier supprimé ou hors planning, id mal formé) → `notFound()` (404), jamais une erreur 500.
2. **Planning publié puis tournoi repassé « terminé » ou dépublié** → les pages affichent « Planning pas encore publié » (dépublié) ou restent lisibles (terminé), sans fuite du brouillon.
3. **Heure « prochaine station » hors du jour du tournoi** (veille, lendemain, entre deux jours, après la fin) → aucune mise en avant erronée : avant → premier passage du jour à venir ; après → rien de mis en avant.
4. **Équipe au repos / trio / passages** : un tour sans rencontre affiche « Repos » ; un trio liste deux adversaires ; en `passages` l'ordre et l'heure de passage s'affichent, en `together` « toutes les équipes de la catégorie ».
5. **Image de plan piégée** (extension .png mais contenu autre, > 2 Mo, SVG) → refusée avec message ; un chargé d'un autre comité ne peut ni téléverser ni lire les positions en écriture.

---

## File Structure

- `supabase/migrations/20261209000950_site_plan.sql` — bucket `tournament-assets`, `tournaments.site_plan_path`, `workshops.plan_x/plan_y`, `public_site_plan(p_slug)`.
- `src/lib/schedule/published.ts` (modifié) — schéma élargi (ids d'équipe, catégories, format de rupture des blocs).
- `src/lib/schedule/views.ts` — vues pures : grille, parcours d'équipe, fiche d'atelier, prochaine station.
- `src/lib/schedule/public-load.ts` — lecture serveur `public_schedule` + `public_site_plan`.
- `src/lib/site-plan/image.ts` — contrôle type/taille/signature (réutilise `hasImageSignature`).
- `src/app/espace/tournois/[id]/plan/{page.tsx,actions.ts}`, `src/components/site-plan/{SitePlanEditor.tsx,SitePlanView.tsx}`.
- `src/app/t/[slug]/planning/page.tsx`, `src/app/t/[slug]/equipe/[numero]/page.tsx`, `src/app/t/[slug]/atelier/[id]/page.tsx`, `src/components/public-schedule/{ScheduleGrid.tsx,TeamItinerary.tsx,WorkshopSheet.tsx,NextStation.tsx,QrBlock.tsx}`.
- `src/app/espace/tournois/[id]/planning/qr/page.tsx` — planche de QR.
- `src/lib/pdf/{load-pdfmake.ts,fonts.ts,common.ts,team-sheets.ts,workshop-sheets.ts,global-grid.ts,registration-form.ts}`, `src/components/pdf/PdfButton.tsx`.

---

### Task 1: Base — plan du site (stockage, positions, lecture publique)

**Files:**
- Create: `supabase/migrations/20261209000950_site_plan.sql`
- Test: `tests/db/site-plan.test.ts`, `tests/db/grants.test.ts` (ajouts)

**Interfaces:**
- Produces:
  - Bucket `tournament-assets` (public en lecture, `file_size_limit` 2097152, types `image/png`, `image/jpeg`, `image/webp`) ; chemin d'objet `<tournament_id>/plan-<horodatage>.<ext>` ; écriture/suppression `authenticated` si `public.can_manage_tournament(<1er dossier>::uuid)` — conversion protégée (chemin mal formé → refus, pas d'erreur de cast) via une fonction `public.storage_tournament_id(name text) returns uuid` (null si invalide).
  - `tournaments.site_plan_path text null` ; `workshops.plan_x numeric null`, `workshops.plan_y numeric null`, check `0..1` et les deux nuls ou les deux renseignés.
  - `set_workshop_plan_position(p_workshop_id uuid, p_x numeric, p_y numeric)` (null/null = retirer) et `set_site_plan(p_tournament_id uuid, p_path text)` (null = retirer) : `authenticated`, `can_manage_tournament`, erreurs `FORBIDDEN`, `PLAN_POSITION_INVALID`, `SITE_PLAN_PATH_INVALID` (le chemin doit commencer par `<p_tournament_id>/`). Audit `site_plan.updated` (ids seulement).
  - `public_site_plan(p_slug text) returns jsonb` : `{ imagePath: string|null, markers: [{ workshopId, label, x, y }] }` pour un tournoi non brouillon ; `anon, authenticated`. Aucune autre colonne d'atelier (ni éducateur·rices, ni barème).
  - `duplicate_tournament` : **ne pas modifier** (le plan n'est pas recopié ; noté dans le doc).

- [ ] **Step 1: Tests db** (`tests/db/site-plan.test.ts`) : chargé du tournoi place puis retire un atelier (`plan_x`/`plan_y` à jour) ; x=1.2 → `PLAN_POSITION_INVALID` ; chargé d'un autre comité → `FORBIDDEN` ; `set_site_plan` avec un chemin d'un autre tournoi → `SITE_PLAN_PATH_INVALID` ; `public_site_plan` sur tournoi brouillon → `null`, sur tournoi ouvert → seulement `workshopId,label,x,y` (vérifier l'ensemble exact des clés). `grants.test.ts` : `anon` peut exécuter `public_site_plan`, pas `set_workshop_plan_position` ni `set_site_plan`.
- [ ] **Step 2:** `pnpm test:db` → FAIL (fonctions absentes).
- [ ] **Step 3:** écrire la migration (politiques storage dans un bloc `do $$ … if exists (select 1 from pg_namespace where nspname = 'storage')`, comme `20261201000500_storage.sql`) ; ajouter les messages français des nouveaux codes dans `errors.ts`.
- [ ] **Step 4:** `pnpm supabase db reset && pnpm test:db` → PASS.
- [ ] **Step 5:** Commit `feat(db): plan du site (image, positions des ateliers, lecture publique)`.

### Task 2: Vues pures de l'instantané publié

**Files:**
- Modify: `src/lib/schedule/published.ts` (schéma : `matches[].teams[].teamId`, `matches[].categoryId`, `teams[] {teamId, number, name, categoryId}`, `categories[]`, `breaks[] {breakIndex, kind, ruptureFormat, workshopId}` — tous présents dans `PublishedSnapshot`, `src/domain/schedule/snapshot.ts`)
- Create: `src/lib/schedule/views.ts`
- Test: `tests/unit/schedule-views.test.ts` (instantané construit avec `buildSnapshot` sur une petite fixture : 6 équipes, 3 ateliers, 2 jours, une rupture `duels`, une `passages`, un trio)

**Interfaces:**
- Produces (toutes pures, entrées = `PublishedSchedule["snapshot"]`) :
  - `type Slot = { dayIndex: number; start: string; end: string; kind: "round" | "break"; round: number | null; title: string }`
  - `globalGrid(s, categoryId: string | null): { days: { dayIndex: number; date: string; workshops: { id: string; label: string; locationLabel: string }[]; rows: { slot: Slot; cells: Record<string, string[]> /* workshopId → libellés « n° 3 Lions » */ }[] }[] }` — colonnes = ateliers ayant au moins une rencontre ce jour-là (filtrées par catégorie) ; lignes de pause avec `cells = {}`.
  - `teamItinerary(s, teamNumber: number): null | { team: { number: number; name: string; categoryLabel: string }; steps: ItineraryStep[] }` où `ItineraryStep = { slot: Slot; status: "match" | "rest" | "break"; workshopId: string | null; workshopLabel: string | null; locationLabel: string | null; opponents: string[]; format: RuptureFormat | null; passage: { order: number; at: string | null } | null }`. Un tour sans rencontre pour l'équipe → `rest` ; ruptures `together` → `opponents = []` et `format = "together"`.
  - `workshopSheet(s, workshopId: string): null | { workshop: { id: string; label: string; locationLabel: string }; steps: { slot: Slot; matches: { teams: string[]; plannedAt: (string | null)[] }[] }[] }` — pauses intercalées ; `null` si l'atelier n'a aucune rencontre.
  - `nextStepIndex(steps: { slot: Slot }[], now: Date): number | null` — premier pas dont `end` > now et dont le jour est aujourd'hui ou plus tard ; `null` après le dernier pas.
  - `versionLabel(version: number | null, publishedAt: string | null): string` → `"Planning version 3 du 14/06/2026 09:05"` (heure de Paris) ou `"BROUILLON"`.

- [ ] **Step 1: Tests** : `teamItinerary(s, 99)` → `null` ; repos au tour où l'équipe ne joue pas ; trio → deux adversaires ; `passages` → `{ order, at }` égal à `plannedAt` ; `globalGrid(s, catA)` ne contient aucune équipe de catB ; `workshopSheet(s, "inconnu")` → `null` ; `nextStepIndex` : veille du tournoi → 0, entre deux tours → tour suivant, après la fin → `null`, entre jour 1 et jour 2 → premier pas du jour 2 ; `versionLabel(3, "2026-06-14T07:05:00Z")` → `"Planning version 3 du 14/06/2026 09:05"`, `versionLabel(null, null)` → `"BROUILLON"`. Le test existant de `published.ts` (staff) reste vert.
- [ ] **Step 2:** `pnpm vitest run tests/unit/schedule-views.test.ts` → FAIL.
- [ ] **Step 3:** implémenter `views.ts` (aucune dépendance React ni Next) ; élargir le schéma de `published.ts` sans casser `StaffSchedule`.
- [ ] **Step 4:** tests → PASS ; `pnpm typecheck`.
- [ ] **Step 5:** Commit `feat: vues du planning publié (grille, parcours d'équipe, fiche d'atelier)`.

### Task 3: Onglet « Plan du site » (chargé)

**Files:**
- Create: `src/app/espace/tournois/[id]/plan/page.tsx`, `src/app/espace/tournois/[id]/plan/actions.ts`, `src/components/site-plan/SitePlanEditor.tsx`, `src/components/site-plan/SitePlanView.tsx`, `src/lib/site-plan/image.ts`
- Modify: `src/app/espace/tournois/[id]/layout.tsx` (onglet « Plan du site » après « Planning »)
- Test: `tests/unit/site-plan-image.test.ts`

**Interfaces:**
- Consumes: Task 1 (bucket, `set_site_plan`, `set_workshop_plan_position`).
- Produces:
  - `SITE_PLAN_MAX_BYTES = 2 * 1024 * 1024` ; `sitePlanExtension(file: { type: string; size: number }): string | null` ; contrôle de signature via `hasImageSignature`.
  - Actions : `uploadSitePlan(formData)` (fichier `image`, supprime l'ancienne image après succès), `removeSitePlan(tournamentId)`, `placeWorkshop(tournamentId, workshopId, x, y)`, `unplaceWorkshop(tournamentId, workshopId)` — toutes `requireTournamentManager`, retour `{ ok: true } | { ok: false; message }`.
  - `<SitePlanView imageUrl markers highlightId?>` : image responsive + repères numérotés positionnés en pourcentage (`left: x*100%`, `top: y*100%`), le repère en surbrillance agrandi et contrasté ; légende textuelle « 1 Foot à 5 (terrain A) » sous l'image (accessibilité). Réutilisé par les pages publiques (Task 4).
  - Éditeur : choisir un atelier dans une liste, cliquer sur l'image pour le placer (coordonnées relatives à l'image affichée), « Retirer » par atelier ; placement aussi au clavier (atelier sélectionné + champs x/y en %).
- [ ] **Step 1: Tests** `site-plan-image.test.ts` : png 1 Ko → `"png"` ; 2 Mo + 1 octet → `null` ; `image/svg+xml` → `null` ; png déclaré mais octets JPEG → signature refusée.
- [ ] **Step 2:** FAIL. **Step 3:** implémenter (téléversement côté serveur avec la session du chargé, comme `src/app/admin/dispositifs/actions.ts`).
- [ ] **Step 4:** `pnpm lint && pnpm typecheck && pnpm test:unit && pnpm build` → PASS ; capture Playwright de l'éditeur avec 3 repères (deviceScaleFactor 1).
- [ ] **Step 5:** Commit `feat: onglet Plan du site (image et placement des ateliers)`.

### Task 4: Pages publiques avec QR

**Files:**
- Create: `src/lib/schedule/public-load.ts`, `src/app/t/[slug]/planning/page.tsx`, `src/app/t/[slug]/equipe/[numero]/page.tsx`, `src/app/t/[slug]/atelier/[id]/page.tsx`, `src/components/public-schedule/{ScheduleGrid.tsx,TeamItinerary.tsx,WorkshopSheet.tsx,NextStation.tsx,QrBlock.tsx}`
- Modify: `src/app/t/[slug]/page.tsx` (lien « Planning » quand publié), `src/app/staff/StaffSchedule.tsx` (lien vers les pages publiques d'atelier si utile, facultatif)
- Test: `tests/unit/public-load.test.ts`

**Interfaces:**
- Consumes: Task 2 (`globalGrid`, `teamItinerary`, `workshopSheet`, `nextStepIndex`, `versionLabel`), Task 3 (`SitePlanView`), `qrSvg` (`src/lib/qr.ts`).
- Produces:
  - `loadPublicSchedule(slug): Promise<{ tournament: { name; slug }; schedule: PublishedSchedule | null; plan: { imageUrl: string | null; markers: … } }>` (`schedule = null` si non publié ; `notFound()` si tournoi absent ou brouillon).
  - Pages : `/t/[slug]/planning?categorie=<id>` (grille par jour, filtre catégorie par liens, grille seule en défilement horizontal), `/t/[slug]/equipe/[numero]` (numéro entier > 0 sinon 404), `/t/[slug]/atelier/[id]` (uuid valide sinon 404). Chaque page : `versionLabel`, `QrBlock` (QR SVG de l'URL absolue `APP_URL + chemin`, bouton « Télécharger le QR » en SVG), plan avec surbrillance (atelier de la page ; pour une équipe, la prochaine station).
  - `NextStation` : composant client qui reçoit les pas et calcule `nextStepIndex(steps, new Date())` après montage (rendu serveur sans mise en avant), rafraîchi chaque minute ; texte « Prochaine station : 10:24, Foot à 5 (terrain A), contre n° 4 Ours ».
  - `generateMetadata` : titre « Équipe n° 3 Lions — <tournoi> », etc. ; `robots: noindex` sur les pages d'équipe et d'atelier.
- [ ] **Step 1: Tests** `public-load.test.ts` (client Supabase simulé) : RPC `public_schedule` → `null` donne `schedule: null` ; forme invalide → `schedule: null` (journalisée, jamais 500) ; URL d'image construite depuis `site_plan_path` avec `getPublicUrl`.
- [ ] **Step 2:** FAIL. **Step 3:** implémenter pages et composants (lecture RPC uniquement, aucun accès aux tables).
- [ ] **Step 4:** `pnpm lint && pnpm typecheck && pnpm test:unit && pnpm build` → PASS ; captures téléphone (Pixel 7) des trois pages et ordinateur de la grille ; vérifier l'absence de défilement horizontal de page.
- [ ] **Step 5:** Commit `feat: pages publiques du planning (grille, équipe, atelier) avec QR et plan`.

### Task 5: PDF — moteur, feuilles d'équipe et fiches d'atelier

**Files:**
- Create: `src/lib/pdf/load-pdfmake.ts`, `src/lib/pdf/fonts.ts`, `src/lib/pdf/common.ts`, `src/lib/pdf/team-sheets.ts`, `src/lib/pdf/workshop-sheets.ts`, `src/components/pdf/PdfButton.tsx`
- Modify: `package.json` (`pdfmake`, `@types/pdfmake` en dev), `src/components/schedule/PlanningWorkspace.tsx` (section « Documents » : toutes les feuilles d'équipe, toutes les fiches d'atelier, depuis la version publiée ou le brouillon courant), pages publiques d'équipe et d'atelier (bouton « Télécharger le PDF » de la page)
- Test: `tests/unit/pdf-docs.test.ts`

**Interfaces:**
- Consumes: Task 2 (vues, `versionLabel`), `qrSvg`.
- Produces:
  - `loadPdfMake(): Promise<PdfMake>` (`import()` dynamique, jamais importé côté serveur ; même principe que `src/lib/registration/load-exceljs.ts`) ; polices Inter (texte) et Bebas Neue (titres) chargées depuis des fichiers auto-hébergés (vérifier que pdfmake accepte les fichiers `@fontsource` ; sinon copier les TTF OFL dans `public/fonts/pdf/` et le noter dans le rapport).
  - Constructeurs purs de définitions de document (testables sans navigateur) :
    - `teamSheetsDoc(input: { snapshot; version: number | null; publishedAt: string | null; tournament: { name; location; dates }; teamNumbers: number[]; urls: Record<number, string>; qr: Record<number, string /* svg */> }): TDocumentDefinitions` — une page par équipe : en-tête (événement, date, lieu, n° et nom, catégorie), tableau Tour / Horaire / Terrain / Activité / Adversaire, pauses et repos intercalés, QR.
    - `workshopSheetsDoc(input: { …; workshopIds: string[]; educators?: Record<string, string>; ruleSummary?: Record<string, string> }): TDocumentDefinitions` — une page par atelier : en-tête (atelier, terrain, éducateur·rices **seulement si fournis**, barème en une ligne), tableau Tour / Horaire / Équipe A / contre / Équipe B / cases de score vides, pauses intercalées, QR.
    - `footer(versionLabel, tournamentName)` commun : « Planning version N du … · <tournoi> · page X/Y ».
  - `<PdfButton build={() => Promise<TDocumentDefinitions>} fileName label />` : charge pdfmake au clic, état « Préparation… », message d'erreur en français.
  - Depuis les pages publiques : aucun prénom d'éducateur·rice (paramètre `educators` non fourni).
- [ ] **Step 1: Tests** `pdf-docs.test.ts` sur les définitions (pas sur le binaire) : 3 équipes → 3 pages (`pageBreak` entre chaque) ; texte du pied « Planning version 2 du … » ou « BROUILLON » ; aucune chaîne de la fixture « joueur » (noms/prénoms de joueur·ses) dans la définition sérialisée ; fiche publique sans éducateur·rices, fiche chargé avec ; repos et pauses présents dans le tableau d'une équipe.
- [ ] **Step 2:** FAIL. **Step 3:** implémenter ; une génération réelle dans Playwright (bouton « Toutes les feuilles d'équipe ») produit un fichier `application/pdf` non vide.
- [ ] **Step 4:** `pnpm lint && pnpm typecheck && pnpm test:unit && pnpm build` → PASS ; vérifier que `pdfmake` n'apparaît pas dans le bundle serveur ni dans le premier chargement des pages (chunk séparé) ; joindre au rapport un PDF d'exemple rendu en image (ex. `pdftoppm`).
- [ ] **Step 5:** Commit `feat: PDF feuilles d'équipe et fiches d'atelier (navigateur)`.

### Task 6: PDF — planning global, fiche d'inscription papier, planche de QR

**Files:**
- Create: `src/lib/pdf/global-grid.ts`, `src/lib/pdf/registration-form.ts`, `src/app/espace/tournois/[id]/planning/qr/page.tsx`
- Modify: `PlanningWorkspace.tsx` (boutons « Planning global (toutes catégories) » / « … par catégorie », lien « Planche de QR »), `src/app/espace/tournois/[id]/equipes/import/page.tsx` ou onglet Inscriptions (bouton « Fiche d'inscription papier »)
- Test: `tests/unit/pdf-global.test.ts`

**Interfaces:**
- Consumes: Task 2 (`globalGrid`), Task 5 (`loadPdfMake`, `footer`, `PdfButton`), réglages d'inscription du tournoi (`tournament.settings.registration`, mêmes champs que `registrationFormSchema` dans `src/lib/registration/forms.ts`).
- Produces:
  - `globalGridDoc(input: { snapshot; version; publishedAt; tournament; categoryId: string | null; perCategory: boolean }): TDocumentDefinitions` — A4 paysage ; en-têtes de tableau répétés (`headerRows: 1`) ; un intertitre par jour ; avec `perCategory`, une grille par catégorie (saut de page entre catégories) ; au-delà de 8 ateliers, les colonnes sont réparties sur plusieurs tableaux successifs (colonne « Tour / Horaire » répétée).
  - `registrationFormDoc(input: { tournament; categories: string[]; rules: RegistrationRules }): TDocumentDefinitions` — fiche vierge : équipe (nom, catégorie à cocher, structure), référent·e (nom, prénom, e-mail, téléphone avec « (facultatif) » selon `requireReferentPhone`), tableau joueur·ses (autant de lignes que `maxPlayers`) avec les colonnes du modèle Excel (`TEMPLATE_COLUMNS` du groupe `player`), attestation d'autorisation parentale ; aucune donnée.
  - Planche de QR (page HTML imprimable, chargé seulement) : une vignette par équipe et par atelier (QR + libellé + URL courte), mise en page `@media print` 3 colonnes ; liens vers les PDF de Task 5.
- [ ] **Step 1: Tests** : 12 ateliers → 2 tableaux par jour, colonne horaire présente dans chacun ; `perCategory` avec 2 catégories → 2 grilles et un saut de page ; filtre catégorie n'affiche aucune équipe d'une autre catégorie ; fiche papier : `maxPlayers = 5` → 5 lignes joueur·se, aucune valeur de cellule pré-remplie, téléphone marqué « (facultatif) » quand non exigé.
- [ ] **Step 2:** FAIL. **Step 3:** implémenter.
- [ ] **Step 4:** `pnpm lint && pnpm typecheck && pnpm test:unit && pnpm build` → PASS ; exemple PDF paysage rendu en image dans le rapport ; capture de la planche de QR.
- [ ] **Step 5:** Commit `feat: PDF planning global, fiche d'inscription papier, planche de QR`.

### Task 7: Parcours bout en bout, documentation, mise en production

**Files:**
- Create: `tests/e2e/public-schedule.spec.ts`
- Modify: `docs/deploiement.md`

- [ ] **Step 1: E2E** (Supabase local, réutiliser les aides de `tests/e2e/schedule.spec.ts`) : chargé → plan du site (téléverser un png de test, placer 2 ateliers) → planning généré et publié → visiteur sans compte : `/t/<slug>/planning` (grille, filtre catégorie), `/t/<slug>/equipe/1` (parcours, QR présent, repère surligné), `/t/<slug>/atelier/<id>` ; `/t/<slug>/equipe/999` → 404 ; dépublier → « Planning pas encore publié » ; téléchargement « Toutes les feuilles d'équipe » → fichier PDF reçu (`%PDF` en tête) ; aucune chaîne de nom de joueur·se dans le HTML des pages publiques.
- [ ] **Step 2:** toute la suite e2e → PASS.
- [ ] **Step 3:** `docs/deploiement.md` : migration `20261209000950` (ordre impératif : migration, vérifications SQL — bucket `tournament-assets` public, `anon` exécute `public_site_plan` mais pas `set_site_plan` —, puis fusion).
- [ ] **Step 4:** Commit `test(e2e)+docs: module 3b`.
- [ ] **Step 5 (contrôleur, après relecture finale) :** appliquer `20261209000950` en production via l'API de gestion, vérifier bucket, droits et lecture publique, PR puis fusion sur demande du porteur.

## Hors de ce plan
Saisie des résultats, classement, chronomètre (module 4) ; phase finale (module 5) ; recopie du plan du site lors de la duplication d'un tournoi.
