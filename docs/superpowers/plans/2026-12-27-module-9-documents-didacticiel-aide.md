# Module 9 — Documents, didacticiel et aide : plan de réalisation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Page Aide classée par onglets, didacticiel en trois parcours mémorisés par compte, document technique PDF et présentation PowerPoint fabriqués à l'avance et téléchargeables depuis l'administration.

**Architecture:** L'aide et le didacticiel sont du code du site : contenus typés dans `src/content/`, composants client, une table `tutorial_views` (une ligne par compte et par parcours, RLS « soi seul »). Les deux documents sont produits hors du site par des scripts du projet (`scripts/documents/`) : Markdown → HTML mis en page par Paged.js → PDF par Chromium ; PowerPoint par pptxgenjs. Les fichiers produits sont déposés dans `public/documents/` et listés par une page « Documents » de l'administration.

**Tech Stack:** Next.js 16.4.6 (lire `node_modules/next/dist/docs/` avant d'écrire du code, AGENTS.md), React 19, TypeScript, Tailwind 4, zod 4, Supabase (Postgres, RLS), Vitest, Playwright ; nouveaux outils de développement : `marked`, `pagedjs`, `pptxgenjs` (devDependencies, jamais chargés par le site).

**Spec:** `docs/superpowers/specs/2026-12-27-module-9-documents-didacticiel-aide-design.md`

## Global Constraints

- Aucun secret, clé, mot de passe, jeton, identifiant de projet ou valeur de variable d'environnement dans un document produit ni dans l'aide ; les réglages se citent par leur nom et leur rôle seulement (spec § 2, § 4 ch. 8).
- Aucun nom réel de joueur·se ou de jeune dans un document ou une capture : données de démonstration à noms fictifs (spec § 2, § 5).
- Présentation : aucun chiffre de participation, aucune mention de l'événement d'avril 2027, aucune technique (décision du porteur, 2026-12-27).
- Contact sur la dernière diapositive et la page de fin du document technique : `valentin.daux@ligue54.org`, avec les logos UFOLEP et UFOLEP 54.
- Logos UFOLEP et UFOLEP 54 sur tous les documents : page de garde, page de fin et pied de chaque page du PDF ; chaque diapositive. Fichiers : `public/brand/ufolep-couleur.png`, `ufolep54-couleur.png` (fond clair), `ufolep-blanc.png`, `ufolep54-blanc.png` (fond noir), `ufostreet-blanc.png` / `ufostreet-noir.png`.
- Charte : noir `#111111`, blanc `#FFFFFF`, jaune `#FFD400`, rouge `#E4002B` ; titres Bebas Neue, texte Inter (fichiers `public/fonts/pdf/`).
- Document technique : A4 portrait ; page de garde, sommaire paginé, page de fin ; numéro de page et date de version sur chaque page ; français clair, vocabulaire de code seulement s'il est indispensable et alors expliqué.
- Présentation : 16:9, 10 à 12 diapositives, au plus un titre, une phrase forte et 3 éléments par diapositive, discours complet dans les commentaires.
- Didacticiel : identifiants de parcours exacts `decouverte`, `administration`, `premier_tournoi` ; boutons exacts « Précédent », « Suivant », « Terminer », « Passer » ; indication « n / total » ; Échap = « Passer » ; « Passer » et « Terminer » enregistrent le parcours comme vu ; une erreur d'enregistrement n'empêche jamais de fermer.
- Didacticiel et aide : seulement pour une personne ayant au moins un rôle (`architect`, `committee_manager`, `tournament_manager`) ; `administration` pour l'architecte seulement.
- Aide : sections aux titres exacts des onglets (`src/components/espace/TournamentTabs.tsx`) : « Infos », « Catégories », « Ateliers », « Format », « Inscriptions », « Équipes », « Planning », « Plan du site », « Staff », « Statistiques », « Résultats » ; plus « Avant de commencer », « Le jour J », « Après le tournoi ».
- Le comportement réel du site fait foi sur les spécifications : tout texte d'aide ou de document est vérifié dans le code.
- Lisible à 320 px, au clavier, sous `prefers-reduced-motion` (pas d'animation).
- Textes en français, écriture inclusive du site (chargé·e, joueur·ses).
- Toute nouvelle table : RLS activée, droits `revoke` puis `grant` explicites ; toute nouvelle fonction SQL `security definer`, `set search_path = ''`.
- Commits terminés par :
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
  `Claude-Session: https://claude.ai/code/session_01XdQTHsKyrQScgySxeEBznR`
- Vérifications : `pnpm typecheck`, `pnpm lint`, `pnpm test:unit`, `pnpm test:db` (Postgres local), e2e `pnpm exec playwright test <fichier> --trace off`.

## Review Focus

1. Les e2e existants se connectent puis cliquent : une bulle de didacticiel qui assombrit l'écran les casserait tous. Attendu : `login()` des e2e pose le cookie `ufostreet-visite=off`, qui empêche le lancement automatique ; seul `tutorial.spec.ts` s'en passe → Task 4.
2. Élément pointé absent (écran 320 px, onglet masqué, liste vide) : la bulle s'affiche centrée, jamais hors écran ni bloquée → test `placeBubble` (Task 3) et e2e 320 px (Task 4).
3. Personne sans rôle (demande en attente) sur `/espace` : aucune bulle, aucune ligne `tutorial_views` écrite, `/espace/aide` redirige vers `/espace` → tests Task 1 et Task 4.
4. Recherche de l'aide avec accents ou majuscules (« equipe », « QR ») : trouve « Équipes », « QR code » ; recherche sans résultat : message « Aucune question ne correspond. » → test `filterHelp` (Task 1).
5. Document produit contenant un secret par erreur : le script de fabrication refuse de produire le fichier si le texte contient une valeur ressemblant à une clé (`eyJ…`, `sk_…`, `sbp_…`, identifiant de projet Supabase `arzaaffnwzaxrkzmnkti`) → test `assertNoSecrets` (Task 5).

---

## Structure des fichiers

- `src/content/aide/sections.ts` — contenu de l'aide (données typées).
- `src/lib/aide/filter.ts` — recherche de l'aide (fonction pure).
- `src/app/(site)/espace/aide/page.tsx`, `src/components/aide/*` — page Aide.
- `supabase/migrations/20270101002700_tutorial_views.sql` — mémoire du didacticiel.
- `src/content/tutorial/tours.ts` — étapes des trois parcours.
- `src/lib/tutorial/{types.ts,seen.ts,actions.ts,place.ts}` — types, lecture, enregistrement, placement.
- `src/components/tutorial/{Tour.tsx,TourLauncher.tsx}` — bulle et lanceur.
- `docs/documents/technique/NN-*.md` — chapitres du document technique (source).
- `docs/documents/presentation/slides.ts` — contenu de la présentation (source).
- `docs/documents/captures/*.png` — captures sur données de démonstration.
- `scripts/documents/{secrets.ts,build-technique.ts,build-presentation.ts,template/}` — fabrication.
- `tests/documents/captures.spec.ts`, `playwright.documents.config.ts` — prise des captures (hors suite e2e).
- `public/documents/{ufostreet-document-technique.pdf,ufostreet-presentation-partenaires.pptx}` — fichiers produits.
- `src/content/documents/versions.json` — date de version de chaque fichier, écrite par les scripts.
- `src/app/(site)/admin/documents/page.tsx` — page Documents.

---

### Task 1: Page Aide

**Files:**
- Create: `src/content/aide/sections.ts`, `src/lib/aide/filter.ts`, `src/app/(site)/espace/aide/page.tsx`, `src/components/aide/HelpBrowser.tsx`
- Modify: `src/components/espace/TournamentTabs.tsx` (lien « Aide »), `src/components/admin/AdminNav.tsx` (lien « Aide »), `src/app/(site)/espace/page.tsx` (lien « Aide »)
- Test: `tests/unit/aide-filter.test.ts`, `tests/unit/aide-sections.test.ts`

**Interfaces:**
- Produces:
  - `type HelpSectionId = "avant" | "infos" | "categories" | "ateliers" | "format" | "inscriptions" | "equipes" | "planning" | "plan" | "staff" | "jour-j" | "statistiques" | "resultats" | "apres"` (ids des onglets = segment d'URL de l'onglet).
  - `type HelpSection = { id: HelpSectionId; title: string; intro: string; blockers: string[]; faq: { q: string; a: string }[] }`
  - `export const HELP_SECTIONS: HelpSection[]` dans cet ordre : avant, infos, categories, ateliers, format, inscriptions, equipes, planning, plan, staff, jour-j, statistiques, resultats, apres.
  - `export function filterHelp(sections: HelpSection[], query: string): HelpSection[]` — garde les sections dont le titre, l'intro, un point bloquant ou une question/réponse contient chaque mot de la requête, comparaison sans accents ni casse ; dans une section gardée pour ses questions seulement, ne garde que les questions qui correspondent ; requête vide → tout.
  - Ancre d'une section : `#<id>` ; adresse `/espace/aide`.
  - `export function hasManagerRole(user: SessionUser): boolean` dans `src/lib/auth/session-model.ts` : vrai si un rôle `architect`, `committee_manager` ou `tournament_manager`.

- [ ] **Step 1: Tests**

```ts
// tests/unit/aide-filter.test.ts
it("requête vide : tout", () => expect(filterHelp(S, "  ")).toEqual(S));
it("sans accents ni casse : « equipe » trouve « Équipes »", () =>
  expect(filterHelp(S, "equipe").map((s) => s.id)).toContain("equipes"));
it("chaque mot doit figurer", () => expect(filterHelp(S, "qr inexistant")).toEqual([]));
it("section gardée par ses questions : seules les questions qui correspondent", () => {
  const r = filterHelp(S, "lien staff");
  expect(r.find((s) => s.id === "staff")!.faq.every((f) => /staff/i.test(f.q + f.a))).toBe(true);
});
// tests/unit/aide-sections.test.ts
it("ordre et titres exacts", () =>
  expect(HELP_SECTIONS.map((s) => s.title)).toEqual([
    "Avant de commencer", "Infos", "Catégories", "Ateliers", "Format", "Inscriptions", "Équipes",
    "Planning", "Plan du site", "Staff", "Le jour J", "Statistiques", "Résultats", "Après le tournoi",
  ]));
it("chaque onglet du tournoi a sa section", () => { /* ids des onglets de TournamentTabs ⊂ ids HELP_SECTIONS */ });
it("chaque section a au moins 3 questions et aucune réponse vide", () => { /* … */ });
it("hasManagerRole", () => { /* staff seul ou aucun rôle → false ; tournament_manager → true */ });
```

Exporter de `TournamentTabs.tsx` la liste des onglets (`TAB_SLUGS`) pour le test d'inclusion.

- [ ] **Step 2: Lancer, vérifier l'échec** — `pnpm vitest run tests/unit/aide-filter.test.ts tests/unit/aide-sections.test.ts` → FAIL (modules absents).

- [ ] **Step 3: Rédiger `HELP_SECTIONS`**

Pour chaque section : `intro` (1 à 2 phrases), `blockers` (ce qui bloque vraiment : conditions de publication, verrous, prérequis — ex. planning impossible sans ateliers ni équipes confirmées), 3 à 8 questions. Source : spécifications des modules (`docs/superpowers/specs/`) **vérifiées dans le code** : messages réels de `src/lib/tournaments/errors.ts`, conditions de `src/lib/tournaments/preparation.ts`, transitions de `src/domain/tournament/status.ts`. Les intitulés de boutons cités entre guillemets sont copiés de l'interface. Ajouter en tête de `sections.ts` un commentaire : contenu à revoir à chaque module.

- [ ] **Step 4: Page `/espace/aide`**

- Serveur : `getSessionUser()` ; pas connecté → `/connexion` ; `!hasManagerRole(user)` → `redirect("/espace")`.
- `PageHero` « Aide », sommaire cliquable (liens `#id`), champ « Rechercher dans l'aide » (`HelpBrowser`, client, appelle `filterHelp`), message « Aucune question ne correspond. » si vide.
- Chaque section : titre dans une bande noire en Bebas Neue (même style que `TournamentTabs`), section ciblée par l'ancre en bloc jaune (`:target`) ; intro ; points bloquants dans un encadré rouge (`NOTICE.alert`) titré « Points bloquants » ; questions en `<details><summary>`.
- Zone vide `<div id="revoir-visites" />` en bas (remplie en Task 4).

- [ ] **Step 5: Liens « Aide »**

- `TournamentTabs` : dernier élément de la barre, lien « Aide » vers `/espace/aide#<onglet actif>` (onglet inconnu → `/espace/aide`), style secondaire de la barre.
- `AdminNav` : lien « Aide » → `/espace/aide` (après « Paramètres »).
- Tableau de bord `/espace` : bouton « Aide » (`buttonClass("neutral")`) près du titre, seulement si `hasManagerRole`.

- [ ] **Step 6: Vérifier** — tests unitaires PASS ; `pnpm typecheck && pnpm lint` ; page vue à 1280 et 320 px sans défilement horizontal (Playwright local, capture à usage interne).

- [ ] **Step 7: Commit** — `feat(aide): page d'aide classée par onglets, recherche, liens depuis les onglets`

---

### Task 2: Mémoire du didacticiel (base et serveur)

**Files:**
- Create: `supabase/migrations/20270101002700_tutorial_views.sql`, `src/lib/tutorial/types.ts`, `src/lib/tutorial/seen.ts`, `src/lib/tutorial/actions.ts`
- Test: `tests/db/tutorial-views.test.ts`, `tests/unit/tutorial-actions.test.ts`

**Interfaces:**
- Produces:
  - Table `public.tutorial_views (user_id uuid not null references public.profiles on delete cascade, tour text not null check (tour in ('decouverte','administration','premier_tournoi')), seen_at timestamptz not null default now(), primary key (user_id, tour))`.
  - RLS : `select` et `insert` pour `authenticated` sur ses seules lignes (`user_id = auth.uid()`) ; ni `update` ni `delete` ; `anon` rien.
  - `src/lib/tutorial/types.ts` : `export const TOUR_IDS = ["decouverte", "administration", "premier_tournoi"] as const; export type TourId = (typeof TOUR_IDS)[number];`
  - `src/lib/tutorial/seen.ts` (`server-only`) : `export async function seenTours(): Promise<Set<TourId> | null>` — lit les lignes de la personne connectée avec la session ; erreur de lecture → `null` (l'appelant ne lance alors rien).
  - `src/lib/tutorial/actions.ts` (`"use server"`) : `export async function markTourSeen(tour: string): Promise<{ ok: boolean }>` — valide `tour` (zod, `TOUR_IDS`), exige une personne connectée avec `hasManagerRole` (sinon `{ ok: false }`, rien écrit), `administration` exige l'architecte ; `insert … on conflict do nothing` (upsert `ignoreDuplicates`) ; jamais d'exception vers le client.

- [ ] **Step 1: Tests base** (`tests/db/tutorial-views.test.ts`, modèle `tests/db/gamification.test.ts`) : une personne insère et lit sa ligne ; ne voit pas celle d'une autre ; ne peut insérer pour une autre (refus RLS) ; `update`/`delete` refusés ; `anon` ne lit rien ; tour inconnu refusé (contrainte) ; doublon sans effet via `on conflict do nothing`.
- [ ] **Step 2: Tests action** (`tests/unit/tutorial-actions.test.ts`, modèle `tests/unit/finish-tournament.test.ts` avec mocks) : tour inconnu → `{ ok: false }` sans écriture ; sans rôle → `{ ok: false }` sans écriture ; `administration` par une chargée non architecte → `{ ok: false }` ; erreur base → `{ ok: false }` ; cas nominal → upsert `{ user_id, tour }` avec `ignoreDuplicates: true` puis `{ ok: true }`.
- [ ] **Step 3: Lancer, vérifier l'échec** — `pnpm test:db` (fichier nouveau) et `pnpm vitest run tests/unit/tutorial-actions.test.ts` → FAIL.
- [ ] **Step 4: Écrire la migration, `seen.ts`, `actions.ts`.**
- [ ] **Step 5: Vérifier** — `pnpm test:db`, `pnpm test:unit`, `pnpm typecheck`, `pnpm lint` PASS.
- [ ] **Step 6: Commit** — `feat(didacticiel): mémoire des parcours vus, par compte`

---

### Task 3: Bulle du didacticiel

**Files:**
- Create: `src/lib/tutorial/place.ts`, `src/components/tutorial/Tour.tsx`, `src/content/tutorial/tours.ts`
- Test: `tests/unit/tutorial-place.test.ts`, `tests/unit/tutorial-tours.test.ts`, `tests/unit/tutorial-tour.test.tsx`

**Interfaces:**
- Consumes: `TourId` (Task 2).
- Produces:
  - `src/content/tutorial/tours.ts` : `export type TourStep = { target: string | null; title: string; body: string }` ; `export const TOURS: Record<TourId, TourStep[]>`. `target` = valeur d'un attribut `data-tour="…"` posé sur la page (Task 4), `null` = bulle centrée.
  - `src/lib/tutorial/place.ts` : `export type Rect = { top: number; left: number; width: number; height: number }` ; `export type Placement = { mode: "anchored"; top: number; left: number; side: "below" | "above" } | { mode: "centered" } | { mode: "sheet" }` ; `export function placeBubble(target: Rect | null, viewport: { width: number; height: number }, bubble: { width: number; height: number }): Placement`. Règles : `viewport.width < 640` → `sheet` (bulle en bas d'écran) ; `target` nul, de taille nulle ou entièrement hors écran → `centered` ; sinon sous la cible si la place suffit, au-dessus sinon, `centered` si ni l'un ni l'autre ; `left` borné pour que la bulle reste dans l'écran avec 12 px de marge.
  - `src/components/tutorial/Tour.tsx` (client) : `export function Tour({ tourId, steps, onClose }: { tourId: TourId; steps: TourStep[]; onClose: (reason: "skip" | "done") => void })`. Rôle `dialog`, `aria-modal="true"`, `aria-labelledby` sur le titre ; focus placé dans la bulle, gardé dedans, rendu à l'élément précédent à la fermeture ; indication `n / total` ; boutons « Précédent » (absent à la 1re étape), « Suivant » / « Terminer » (dernière), « Passer » toujours ; Échap → `onClose("skip")` ; cible mise en valeur par une découpe (ombre `0 0 0 9999px` noire à 60 %) et défilée dans la vue (`scrollIntoView({ block: "center" })`) ; repositionnement au redimensionnement et au défilement ; aucune transition sous `prefers-reduced-motion`.

- [ ] **Step 1: Tests**

```ts
// tests/unit/tutorial-place.test.ts
const vp = { width: 1280, height: 800 }, b = { width: 360, height: 200 };
it("écran étroit : feuille en bas", () => expect(placeBubble({ top: 10, left: 10, width: 50, height: 20 }, { width: 320, height: 640 }, b)).toEqual({ mode: "sheet" }));
it("sans cible : centrée", () => expect(placeBubble(null, vp, b)).toEqual({ mode: "centered" }));
it("cible de taille nulle ou hors écran : centrée", () => { /* width 0 ; top 2000 */ });
it("place sous la cible", () => expect(placeBubble({ top: 100, left: 100, width: 200, height: 40 }, vp, b)).toMatchObject({ mode: "anchored", side: "below" }));
it("pas de place dessous : au-dessus", () => expect(placeBubble({ top: 700, left: 100, width: 200, height: 40 }, vp, b)).toMatchObject({ side: "above" }));
it("cible au bord droit : bulle bornée à 12 px", () => expect(placeBubble({ top: 100, left: 1250, width: 20, height: 20 }, vp, b)).toMatchObject({ left: 1280 - 360 - 12 }));
// tests/unit/tutorial-tours.test.ts
it("chaque parcours : bornes de la spec", () => {
  expect(TOURS.decouverte.length).toBeGreaterThanOrEqual(5); expect(TOURS.decouverte.length).toBeLessThanOrEqual(6);
  expect(TOURS.administration.length).toBeGreaterThanOrEqual(3); expect(TOURS.administration.length).toBeLessThanOrEqual(4);
  expect(TOURS.premier_tournoi.length).toBeGreaterThanOrEqual(5); expect(TOURS.premier_tournoi.length).toBeLessThanOrEqual(6);
});
it("textes courts : titre ≤ 40 caractères, texte ≤ 220", () => { /* … */ });
// tests/unit/tutorial-tour.test.tsx (renderToStaticMarkup)
it("1re étape : pas de « Précédent », « Passer » et « 1 / n » présents, rôle dialog", () => { /* … */ });
```

- [ ] **Step 2: Lancer, vérifier l'échec.**
- [ ] **Step 3: Écrire `place.ts`, `Tour.tsx`, puis `TOURS`.** Contenu des étapes (spec § 6) :
  - `decouverte` : tableau de bord et « À faire » ; liste des tournois et vues ; « Créer un tournoi » ; saison ; aide (`target: "aide"`).
  - `administration` : menu (demandes d'accès, utilisateurs, comités et dispositifs, catalogue) ; page « Documents » ; lien vers l'espace des tournois ; aide.
  - `premier_tournoi` : onglets dans l'ordre de préparation (Infos → … → Staff) ; statut et publication ; planning ; accès du staff ; jour J (table de marque, écran géant) ; clôture et résultats.
  Valeurs de `target` choisies ici et reprises telles quelles en Task 4.
- [ ] **Step 4: Vérifier** — tests PASS, `pnpm typecheck`, `pnpm lint`.
- [ ] **Step 5: Commit** — `feat(didacticiel): bulle pas à pas et contenu des trois parcours`

---

### Task 4: Lancement des parcours dans le site

**Files:**
- Create: `src/lib/tutorial/launch.ts`, `src/components/tutorial/TourLauncher.tsx`, `src/components/tutorial/ReplayTours.tsx`, `tests/e2e/tutorial.spec.ts`
- Modify: `src/app/(site)/espace/page.tsx`, `src/app/(site)/admin/layout.tsx`, `src/app/(tournoi)/espace/tournois/[id]/layout.tsx`, `src/components/espace/TournamentTabs.tsx`, `src/components/admin/AdminNav.tsx`, `src/app/(site)/espace/aide/page.tsx`, `tests/e2e/helpers.ts`
- Test: `tests/unit/tutorial-launcher.test.ts`

**Interfaces:**
- Consumes: `seenTours`, `markTourSeen`, `TOURS`, `Tour`, `hasManagerRole` (Tasks 1–3).
- Produces:
  - `export function shouldAutoStart({ tour, seen, user, optOut }: { tour: TourId; seen: Set<TourId> | null; user: SessionUser | null; optOut: boolean }): boolean` (dans `src/lib/tutorial/launch.ts`) : faux si `optOut`, `seen === null`, pas de `user`, pas de rôle, déjà vu, ou `administration` sans architecte.
  - Cookie d'opt-out : nom exact `ufostreet-visite`, valeur `off` (lu côté serveur, `cookies()`).
  - Rejouer : paramètre d'URL `?visite=<TourId>` lance le parcours sans rien enregistrer.
  - `TourLauncher` (serveur) : `{ tour: TourId; replay?: boolean }` ; rend `Tour` (client) si `shouldAutoStart` ou `replay` ; à la fermeture d'un lancement automatique, appelle `markTourSeen` (sans attendre, erreur ignorée) puis masque la bulle.

- [ ] **Step 1: Tests unitaires `shouldAutoStart`** : chaque cas faux ci-dessus, et vrai pour une chargée sans ligne vue.
- [ ] **Step 2: Lancer, vérifier l'échec.**
- [ ] **Step 3: Écrire `launch.ts`, `TourLauncher`, puis brancher**
  - `/espace` : `<TourLauncher tour="decouverte" replay={visite === "decouverte"} />` ; attributs `data-tour` sur les zones visées par `TOURS.decouverte`.
  - `admin/layout.tsx` : `administration` (architecte) ; attributs `data-tour` dans `AdminNav` (dont « Documents », lien ajouté en Task 10 : tant qu'il n'existe pas, l'étape s'affiche centrée).
  - Layout du tournoi : `premier_tournoi` ; attributs `data-tour` dans `TournamentTabs` et l'en-tête du tournoi.
  - Page Aide, zone `#revoir-visites` (`ReplayTours`) : « Revoir la découverte » → `/espace?visite=decouverte` ; « Revoir le premier tournoi » → onglet Infos du tournoi le plus récent géré (`/espace/tournois/<id>/infos?visite=premier_tournoi`), bouton désactivé avec « Créez d'abord un tournoi. » s'il n'y en a aucun ; « Revoir l'administration » (architecte) → `/admin/demandes?visite=administration`.
- [ ] **Step 4: Opt-out des e2e** — dans `login()` de `tests/e2e/helpers.ts`, avant `goto("/connexion")` : `await page.context().addCookies([{ name: "ufostreet-visite", value: "off", url: "http://localhost:3000" }])`. Vérifier par recherche que **toute** connexion des e2e passe par `login()` ou pose le même cookie.
- [ ] **Step 5: `tests/e2e/tutorial.spec.ts`** (connexion sans le cookie, utilisateur remis à zéro : lignes `tutorial_views` supprimées par le client service) :
  1. Chargé·e : `/espace` → dialogue « 1 / n » visible ; « Suivant » ×2 ; « Passer » → fermé ; ligne `decouverte` en base ; rechargement → pas de dialogue.
  2. Ouverture d'un tournoi → `premier_tournoi` visible ; Échap → fermé et enregistré.
  3. Aide → « Revoir la découverte » → dialogue ; « Terminer » à la fin ; aucune nouvelle ligne (rejouer n'écrit rien).
  4. Architecte : `/admin/demandes` → `administration` visible.
  5. 320 px : bulle en bas d'écran, aucun défilement horizontal, boutons atteignables.
  6. Demandeur sans rôle : `/espace` → aucun dialogue ; `/espace/aide` → redirigé vers `/espace`.
- [ ] **Step 6: Vérifier** — tests unitaires ; e2e `tutorial.spec.ts` **et toute la suite e2e** (`pnpm test:e2e --trace off`) PASS.
- [ ] **Step 7: Commit** — `feat(didacticiel): parcours lancés à la première visite, rejouables depuis l'aide`

---

### Task 5: Chaîne de fabrication du document technique

**Files:**
- Create: `scripts/documents/secrets.ts`, `scripts/documents/build-technique.ts`, `scripts/documents/template/technique.html`, `scripts/documents/template/technique.css`, `docs/documents/technique/00-sommaire.md` … `11-glossaire.md` (titres et une phrase provisoire chacun), `src/content/documents/versions.json`
- Modify: `package.json` (devDependencies `marked`, `pagedjs` ; script `"documents:technique": "tsx scripts/documents/build-technique.ts"`)
- Test: `tests/unit/documents-secrets.test.ts`

**Interfaces:**
- Produces:
  - `export function assertNoSecrets(text: string, source: string): void` — lève `Error` nommant `source` si `text` contient : `eyJ[A-Za-z0-9_-]{20,}`, `sk_(live|test)_`, `sbp_[A-Za-z0-9]{20,}`, `arzaaffnwzaxrkzmnkti`, `-----BEGIN`, `service_role` suivi de `=` ou `:` et d'une valeur, `password\s*[=:]\s*\S`.
  - `pnpm documents:technique` → `public/documents/ufostreet-document-technique.pdf` et met à jour `versions.json` : `{ "technique": "AAAA-MM-JJ", "presentation": "AAAA-MM-JJ" | null }`.
  - Chapitres : un fichier Markdown par chapitre de la spec § 4, nommés `01-en-bref.md`, `02-qui-fait-quoi.md`, `03-vie-d-un-tournoi.md`, `04-plan-du-site.md`, `05-regles.md`, `06-donnees.md`, `07-construction.md`, `08-maintenance.md`, `09-choix.md`, `10-liens.md`, `11-glossaire.md` ; titre de chapitre = premier `#`. Encadrés « À retenir » : bloc `> **À retenir** …`. Schémas : HTML ou SVG en ligne dans le Markdown.

- [ ] **Step 1: Tests `assertNoSecrets`** — chaque motif lève avec le nom de la source ; un texte qui cite « la clé de service (`SUPABASE_SERVICE_ROLE_KEY`) » par son nom sans valeur ne lève pas.
- [ ] **Step 2: Lancer, vérifier l'échec.**
- [ ] **Step 3: Écrire le script**
  - Lit les chapitres dans l'ordre, `assertNoSecrets` sur chacun, convertit avec `marked`, injecte dans le gabarit.
  - Gabarit : page de garde (fond noir texturé `public/brand/texture-mur.png`, logo UFOSTREET blanc, titre « Document technique », sous-titre « UFOSTREET League — la plateforme des tournois multisports UFOLEP », date de version, logos UFOLEP et UFOLEP 54 blancs) ; sommaire généré depuis les titres `#` et `##` avec numéros de page (`target-counter` de Paged.js) et liens ; chapitres avec bandeau de titre jaune ; pied de page sur chaque page hors garde et fin : petits logos UFOLEP et UFOLEP 54, « Document technique — version AAAA-MM-JJ », « page n / N » ; page de fin noire : logos, « Fais vivre le ballon », `valentin.daux@ligue54.org`, date de version.
  - Polices Bebas Neue et Inter depuis `public/fonts/pdf/` (`@font-face`, chemins `file://`).
  - Ouvre le HTML dans Chromium (Playwright `chromium.launch()`, `executablePath` depuis `PW_CHROMIUM_PATH` si défini), attend la fin de Paged.js, `page.pdf({ preferCSSPageSize: true, printBackground: true })`.
- [ ] **Step 4: Vérifier** — `pnpm documents:technique` produit le PDF ; ouvrir les pages 1, 2, une page de chapitre et la dernière en image (pdfjs-dist ou capture) : garde, sommaire paginé, pied avec logos et numéro, page de fin conformes ; `pnpm test:unit`, `pnpm typecheck`, `pnpm lint` PASS.
- [ ] **Step 5: Commit** — `feat(documents): fabrication du document technique (garde, sommaire, pied, fin)` (avec le PDF provisoire et `versions.json`).

---

### Task 6: Document technique — chapitres 1 à 5

**Files:** Modify: `docs/documents/technique/01-en-bref.md` … `05-regles.md` ; régénérer `public/documents/ufostreet-document-technique.pdf`, `src/content/documents/versions.json`

- [ ] **Step 1: Rédiger** selon la spec § 4 (chapitres 1 à 5), à partir de la spécification mère et des spécifications de modules, chaque affirmation vérifiée dans le code (rôles : `src/lib/auth/`, RLS des migrations ; statuts : `src/domain/tournament/status.ts` ; pages : `src/app/` ; règles : `src/domain/`). Ch. 4 : tableau page → public → usage, couvrant toutes les pages de `src/app/**/page.tsx`. Ch. 3 : un schéma des étapes d'un tournoi (création → inscriptions → planning → jour J → clôture → archivage). Encadrés « À retenir » en fin de chapitre.
- [ ] **Step 2: Vérifier** — `pnpm documents:technique` sans erreur ; lecture des pages produites : aucun bloc de code hors noms indispensables expliqués, tableaux lisibles, pas de débordement.
- [ ] **Step 3: Commit** — `docs(documents): document technique, chapitres 1 à 5`

---

### Task 7: Document technique — chapitres 6 à 11

**Files:** Modify: `docs/documents/technique/06-donnees.md` … `11-glossaire.md` ; régénérer le PDF et `versions.json`

- [ ] **Step 1: Rédiger** selon la spec § 4 (chapitres 6 à 11).
  - Ch. 6 : données collectées (formulaires d'inscription), stockage UE, qui voit quoi (RLS), conservation et archivage (module 6c), mineur·es et droit à l'image.
  - Ch. 7 : schéma d'ensemble (navigateur ↔ site Cloudflare Workers ↔ Supabase ; e-mails ; GitHub) ; pourquoi les calculs lourds se font dans le navigateur (limite CPU des Workers).
  - Ch. 8 : du code au site en ligne (vérifications automatiques `CI`, déploiement `Déploiement` à la fusion sur `main`), migrations, renvoi vers `docs/deploiement.md`, liste des réglages **par nom et rôle** (lus dans `docs/deploiement.md`, `.env.example` s'il existe, `wrangler` et workflows), jamais de valeur.
  - Ch. 9 : décisions par module, tirées des marques **[Décidé]** et des sections « Approches » des spécifications.
  - Ch. 10 : site en ligne `https://ufostreet.ufolep-tournois-ufolep54.workers.dev`, dépôt `https://github.com/MWCompta/UFOLEP-UFOSTREET`, documents de référence, services.
  - Ch. 11 : termes du tournoi (atelier, rupture, TIPO, QPV, ZRR, rotation, phase finale…) et termes techniques employés dans le document.
- [ ] **Step 2: Vérifier** — `pnpm documents:technique` (qui passe `assertNoSecrets`) ; recherche manuelle dans le PDF texte (`pdftotext` ou pdfjs-dist) d'aucune valeur de `.env.local` ; sommaire à jour.
- [ ] **Step 3: Commit** — `docs(documents): document technique, chapitres 6 à 11`

---

### Task 8: Captures sur données de démonstration

**Files:** Create: `playwright.documents.config.ts`, `tests/documents/captures.spec.ts`, `docs/documents/captures/*.png` ; Modify: `package.json` (`"documents:captures": "playwright test -c playwright.documents.config.ts --trace off"`)

**Interfaces:**
- Produces: captures nommées `classement-public-mobile.png`, `ecran-geant.png`, `equipe-defis-mobile.png`, `saisie-staff-mobile.png`, `saison-national.png`, `planning-public-mobile.png` (1600 px de large pour l'écran et les pages bureau, `deviceScaleFactor: 2`).
- `playwright.documents.config.ts` : `testDir: "tests/documents"`, même `baseURL` et options Chromium que `playwright.config.ts` ; la suite e2e (`tests/e2e`) ne voit pas ce dossier.

- [ ] **Step 1: Écrire `captures.spec.ts`** — crée un tournoi de démonstration complet avec les aides des e2e (`tests/e2e/helpers.ts`, base locale seulement) : noms d'équipes fictifs (« Les Comètes », « Street Lions »…), joueur·ses aux prénoms inventés jamais affichés, résultats saisis pour une partie des tours, tournoi lancé (pour l'écran géant et les défis) ; puis capture chaque écran.
- [ ] **Step 2: Lancer** — `pnpm documents:captures` (base locale et `pnpm dev` démarrés) → 6 PNG ; les regarder : aucun nom de joueur·se, aucune donnée réelle.
- [ ] **Step 3: Commit** — `docs(documents): captures de démonstration pour la présentation`

---

### Task 9: Présentation partenaires

**Files:** Create: `docs/documents/presentation/slides.ts`, `scripts/documents/build-presentation.ts` ; Modify: `package.json` (devDependency `pptxgenjs`, script `"documents:presentation": "tsx scripts/documents/build-presentation.ts"`) ; produire `public/documents/ufostreet-presentation-partenaires.pptx`, mettre à jour `versions.json`
- Test: `tests/unit/documents-slides.test.ts`

**Interfaces:**
- Produces: `export type Slide = { title: string; line?: string; points?: string[]; image?: string; notes: string }` ; `export const SLIDES: Slide[]`.

- [ ] **Step 1: Tests `SLIDES`** — 10 à 12 diapositives ; `points` ≤ 3 ; `notes` non vides ; aucun chiffre de participation ni « 2027 » ni « avril » dans `title`/`line`/`points`/`notes` (regex `/\b20\d\d\b|avril/i`) ; dernière diapositive contient `valentin.daux@ligue54.org` ; `assertNoSecrets` sur tout le texte ; chaque `image` existe dans `docs/documents/captures/`.
- [ ] **Step 2: Lancer, vérifier l'échec.**
- [ ] **Step 3: Rédiger `SLIDES`** selon le fil de la spec § 5 (12 points) et sa règle d'exactitude ; discours complet (6 à 12 phrases) dans `notes`.
- [ ] **Step 4: Écrire le script** — pptxgenjs, `LAYOUT_WIDE` (16:9) ; couverture et fin sur fond noir texturé, logo UFOSTREET ; autres diapositives fond blanc, bandeau de titre noir, accent jaune ; logos UFOLEP et UFOLEP 54 sur chaque diapositive (blancs sur noir, couleur sur clair) ; titres `fontFace: "Bebas Neue"`, texte `"Inter"` ; captures en image ; `slide.addNotes(notes)`. Lire au préalable la compétence `anthropic-skills:pptx` si disponible pour vérifier le rendu.
- [ ] **Step 5: Vérifier** — `pnpm documents:presentation` ; rendu de chaque diapositive en image (LibreOffice `soffice --headless --convert-to pdf` si présent, sinon lecture du XML) : rien ne déborde, 3 éléments au plus, logos présents ; tests PASS.
- [ ] **Step 6: Commit** — `feat(documents): présentation pour financeurs et partenaires`

---

### Task 10: Page « Documents » de l'administration

**Files:** Create: `src/app/(site)/admin/documents/page.tsx`, `tests/e2e/documents.spec.ts` ; Modify: `src/components/admin/AdminNav.tsx`, `docs/superpowers/specs/2026-11-30-plateforme-tournois-ufostreet-design.md` (§ 19 « Module 9 — fait »)

- [ ] **Step 1: Page** — `requireArchitect()` (garde du layout) ; titre « Documents » ; deux cartes : « Document technique » (PDF, « pour les partenaires techniques et les développeur·ses ») et « Présentation partenaires » (PowerPoint, « pour les financeurs et partenaires »), chacune avec « Version du JJ/MM/AAAA » lue dans `versions.json` et un bouton « Télécharger » (lien `/documents/<fichier>` avec `download`) ; sous la présentation : « Pour un affichage fidèle, installez la police Bebas Neue » avec lien vers `/fonts/pdf/BebasNeue-Regular.ttf`. `AdminNav` : entrée « Documents » (`data-tour` attendu par `TOURS.administration`).
- [ ] **Step 2: e2e `documents.spec.ts`** — architecte : menu « Documents » → deux cartes, chaque lien répond 200 avec le bon type (`application/pdf`, `application/vnd.openxmlformats-officedocument.presentationml.presentation`) ; chargé·e non architecte : `/admin/documents` → 404 (comme `admin-guard.spec.ts`).
- [ ] **Step 3: Spécification mère** — § 19 « Module 9 — Documents, didacticiel et aide (fait) », sur le modèle du § 18 ; mention : régénérer les documents (`pnpm documents:captures`, `documents:technique`, `documents:presentation`) à chaque module qui change le site.
- [ ] **Step 4: Vérifier** — `pnpm typecheck`, `pnpm lint`, `pnpm test:unit`, `pnpm test:db`, `pnpm test:e2e --trace off` PASS.
- [ ] **Step 5: Commit** — `feat(documents): page Documents de l'administration`
