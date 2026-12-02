# Module 2 bis — Retours du porteur : Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Appliquer les 13 retours du porteur après essai du module 2 : identité UFOSTREET sur tout le site, ergonomie des onglets, QPV/ZRR automatiques, modèle Excel vierge + import, staff « complet » et lien réaffichable, inscription individuelle avec proposition automatique d'équipes.

**Architecture:** Même socle (Next.js + Supabase, sécurité en base, logique pure dans `src/domain/`). Les nouvelles écritures publiques passent par le serveur (client service role) comme l'inscription d'équipe. Le classement QPV/ZRR est calculé **en base** au moment de l'enregistrement d'un·e joueur·se, à partir des coordonnées et du code commune fournis par l'API Adresse.

**Tech Stack:** existant + `exceljs` (lecture/écriture du fichier **dans le navigateur** uniquement).

**Spec:** `docs/superpowers/specs/2026-11-30-plateforme-tournois-ufostreet-design.md` — §16 (retours du 2026-12-03), plus §5, §7, §11.

## Global Constraints

- Tout ce qui s'appliquait aux modules 1 et 2 s'applique (français, RLS + droits explicites sur chaque nouvelle table, `security definer` + `search_path = ''`, aucune donnée nominative publique, journal sans données personnelles, `tests/db/grants.test.ts` tenu à jour).
- Libellé : « Événement UFOSTREET » (valeur stockée `rdv` inchangée).
- Minimum de joueur·ses par équipe par défaut : **5**.
- Rôle staff ajouté : `full` = « Staff complet » (accueil + saisie des scores + table de marque).
- Lien staff conservé chiffré : AES-GCM 256, clé base64 de 32 octets dans le secret `STAFF_TOKEN_KEY` ; en base `token_ciphertext text` (format `v1.<iv base64url>.<chiffré base64url>`), l'empreinte SHA-256 reste la clé de recherche.
- Excel : modèle **vierge** (aucune donnée d'équipe), généré et lu **dans le navigateur** ; le serveur revalide tout.
- QPV : périmètres officiels 2024 (ANCT) ; ZRR : liste officielle des communes « France Ruralités Revitalisation » (FRR, 2024). Pas de PostGIS : test point-dans-polygone en SQL sur les candidats filtrés par rectangle englobant.
- Équipes proposées depuis les joueur·ses seul·es : même catégorie, taille = `minPlayers` du tournoi, reste réparti sur les équipes existantes (jamais une équipe < `minPlayers` si évitable, jamais > `maxPlayers`) ; noms « Équipe libre 1, 2… ».
- Photos d'accueil : réglage du dispositif (`theme.heroImages`, chemins dans le bucket `program-assets`), jamais dans le dépôt.

## Review Focus

1. **Import Excel hostile** (colonnes manquantes, 5 000 lignes, dates Excel numériques, cellules formules) → refus propre avec compte rendu, rien d'enregistré partiellement → tests Task 6.
2. **Joueur·se seul·e mineur·e sans responsable légal ou sans attestation** → refus → tests Task 7.
3. **Proposition d'équipes** avec effectifs non divisibles, catégorie féminine, joueur·ses déjà affecté·es → résultat conforme aux règles, aucune perte ni doublon → tests Task 8.
4. **Lien staff réaffiché** : seul un chargé du tournoi peut le lire ; clé absente → réaffichage indisponible mais le reste fonctionne → tests Task 5.
5. **Adresse sans coordonnées** (saisie libre) → QPV/ZRR « inconnu », jamais « non » → tests Task 3.

---

### Task 1: Corrections rapides d'ergonomie

**Files:** `src/app/espace/tournois/event-types.ts`, `src/domain/tournament/settings.ts` (minPlayers 5), `src/app/globals.css` (curseur), `src/app/espace/tournois/[id]/ateliers/*`, `src/app/espace/tournois/[id]/format/*`, `src/app/espace/tournois/[id]/staff/page.tsx`, `src/lib/tournaments/staff.ts`, tests unitaires associés.

**Interfaces:**
- Produces: `STAFF_ROLE_DESCRIPTIONS: Record<StaffRole, string>` dans `src/lib/tournaments/staff.ts` (texte court des droits) ; `applyDurationToAll(tournamentId, minutes)` (action) ; composant client `FinalsFormatFields` qui grise/désactive les champs sans objet selon le format (`qualifiers` seulement pour `final_pool`/`custom` ; `thirdPlace` pour `semis`/`quarters` ; `placementMatches` pour `quarters` ; `seeding`/`tieBreak` désactivés pour `none`).
- Ateliers : lignes alternées (`odd:bg-surface`) + bordure, bouton « Ajouter <nom de l'activité> » ; champ durée sur chaque atelier ; formulaire « Appliquer à tous les ateliers : [n] min » (1..240).
- Curseur : `button, [role="button"], a, summary, label[for], select, input[type=checkbox], input[type=radio] { cursor: pointer }` et `:disabled { cursor: not-allowed }`.

- [ ] **Step 1: Tests** : `defaultSettings("rdv").registration.minPlayers === 5` ; libellé `rdv` = « Événement UFOSTREET » ; `STAFF_ROLE_DESCRIPTIONS` a une entrée par rôle ; fonction pure `finalsFieldState(format)` → `{ qualifiers, thirdPlace, placementMatches, seeding, tieBreak }` booléens (activés), cas des 8 formats ; schéma « appliquer à tous » (1..240).
- [ ] **Step 2:** FAIL. **Step 3:** implémenter. **Step 4:** `pnpm lint && pnpm typecheck && pnpm test:unit && pnpm build` → PASS.
- [ ] **Step 5: Commit** `feat: ergonomie des onglets (ateliers, format, staff) et curseur`

---

### Task 2: Identité visuelle UFOSTREET sur tout le site

**Files:** `src/domain/theme/tokens.ts` (+ `heroImages`), `src/app/page.tsx` (accueil), `src/app/layout.tsx`, `src/app/globals.css`, `src/components/theme/*` (en-tête, pied de page « Fais vivre le ballon »), `src/app/t/[slug]/*` (pages publiques), `src/app/espace/*` et `src/app/admin/*` (habillage sobre), `src/app/admin/dispositifs/*` (téléversement des photos d'accueil), tests unitaires.

**Interfaces:**
- `ThemeTokens.heroImages: string[]` (0..6 chemins, même règle que `logoPath`), défaut `[]` ; ancien thème sans le champ → `[]`.
- Administration dispositif : téléverser / supprimer / réordonner les photos d'accueil (png/jpeg/webp, ≤ 1 Mo, contrôle de signature comme le logo).
- Accueil : bandeau plein écran avec photo(s) en fondu, logo, accroche « UFO STREET LEAGUE », boutons « Voir les tournois » / « Organiser un tournoi » ; **fond gris texturé** (dégradé + grain CSS, sans image externe) sur tout le site ; titres en police de titre (Bebas Neue) en capitales ; jaune pour les actions principales ; pages publiques de tournoi aux mêmes codes ; espaces chargé et architecte : même en-tête/fond, cartes blanches lisibles.
- Liste publique « Tournois à venir » sur l'accueil (tournois non brouillons, triés par date ; nom, date, lieu, lien).
- Accessibilité : contrastes ≥ 4.5 (vérifiés par `validateTheme`), `alt` sur les photos, animation désactivée si `prefers-reduced-motion`.

- [ ] **Step 1: Tests** : `validateTheme` accepte `heroImages` valides, refuse > 6 ou chemin avec `..` ; `resolveTheme` d'un ancien thème → `heroImages: []`.
- [ ] **Step 2:** FAIL. **Step 3:** implémenter. **Step 4:** checks + build ; captures d'écran Playwright (accueil bureau + mobile, page publique d'un tournoi, espace chargé) jointes au rapport.
- [ ] **Step 5: Commit** `feat: identité visuelle UFOSTREET sur tout le site`

---

### Task 3: Base — QPV / ZRR automatiques

**Files:** `supabase/migrations/20261204000800_priority_areas.sql`, `scripts/load-priority-areas.ts`, `tests/db/priority-areas.test.ts`, `tests/db/grants.test.ts`.

**Interfaces:**
- Tables : `qpv_areas(code text pk, name text, commune_insee text, min_lon/min_lat/max_lon/max_lat double precision, rings jsonb not null)` (multipolygone : tableau de polygones, chacun tableau d'anneaux `[[lon,lat],…]`) ; `frr_communes(insee_code text pk, name text)`. Lecture : `authenticated` seulement (aucun `anon`) ; écriture : `service_role`.
- `players` : + `latitude double precision`, `longitude double precision`, `insee_code text`, `in_qpv boolean` (null = inconnu), `qpv_code text`, `in_frr boolean` (null = inconnu).
- `public.locate_priority_areas(p_lon double precision, p_lat double precision, p_insee text) returns table(in_qpv boolean, qpv_code text, in_frr boolean)` — `stable security definer` ; coordonnées nulles → `in_qpv` null ; `p_insee` nul → `in_frr` null ; point-dans-polygone par lancer de rayon (anneaux intérieurs = trous) sur les seuls candidats dont le rectangle contient le point.
- `_register_team` (et le futur enregistrement individuel) lit `longitude`, `latitude`, `insee_code` facultatifs dans chaque joueur·se et remplit les colonnes via `locate_priority_areas`. Mise à jour d'adresse par le chargé : coordonnées remises à null (adresse saisie à la main) → `in_qpv`/`in_frr` null.
- Retrait de `teams.priority_area` (colonne supprimée, RPC et UI ajustées).
- `scripts/load-priority-areas.ts <qpv.geojson> <frr.csv>` : charge les deux jeux de données (idempotent, `on conflict do update`) avec la clé service ; documente les URLs officielles utilisées (data.gouv.fr : « Quartiers prioritaires de la politique de la ville (QPV) 2024 », liste des communes FRR 2024).
- [ ] **Step 1: Tests** (polygones fictifs en fixture) : point intérieur → `in_qpv = true` + code ; point dans un trou → false ; point hors de tout rectangle → false ; coordonnées nulles → null ; commune FRR → `in_frr = true` ; commune absente → false ; inscription via `submit_team_registration` avec coordonnées → colonnes renseignées ; sans coordonnées → null ; `anon` ne lit ni `qpv_areas` ni les colonnes des joueur·ses.
- [ ] **Step 2:** FAIL. **Step 3:** migration + script. **Step 4:** `pnpm test:db` → PASS.
- [ ] **Step 5: Commit** `feat(db): QPV et ZRR déterminés automatiquement depuis l'adresse`

---

### Task 4: Adresse → coordonnées, formulaire, compteurs

**Files:** `src/domain/address/ban.ts` (+ `longitude`, `latitude`, `inseeCode`), `src/components/address/AddressInput.tsx`, `src/components/registration/TeamForm.tsx` (retrait du champ quartier, champs cachés), `src/lib/registration/forms.ts`, `src/app/espace/tournois/[id]/equipes/*` (compteurs QPV/ZRR), tests.

**Interfaces:** `AddressSuggestion` gagne `longitude: number; latitude: number; inseeCode: string` (depuis `geometry.coordinates` et `properties.citycode`) ; une modification manuelle du texte d'adresse après un choix efface ces trois valeurs ; payload joueur : `longitude`, `latitude`, `insee_code` (ou null). Onglet Équipes : encart « Quartiers prioritaires : x joueur·ses en QPV, y en ZRR/FRR, z inconnu·es » (chargé seulement).
- [ ] **Step 1: Tests** : `parseBanResponse` extrait coordonnées et code commune ; feature sans géométrie ignorée ; schéma joueur : coordonnées hors bornes refusées, absentes acceptées ; payload sans `priority_area`.
- [ ] **Step 2:** FAIL. **Step 3:** implémenter. **Step 4:** checks + build. **Step 5: Commit** `feat: coordonnées d'adresse et compteurs QPV/ZRR`

---

### Task 5: Staff complet et lien réaffichable

**Files:** `supabase/migrations/20261204000810_staff_full_role.sql`, `src/lib/staff/token-crypto.ts`, `src/app/espace/tournois/[id]/staff/*`, `src/app/staff/*`, tests unitaires + db, `docs/deploiement.md` (secret `STAFF_TOKEN_KEY`).

**Interfaces:**
- SQL : rôle `full` accepté partout où `staff_role` est vérifié ; `is_tournament_staff(t, roles)` vrai pour `full` quel que soit `roles` ; `staff_tokens.token_ciphertext text` ; `create_staff_token` prend `p_token_ciphertext text default null` ; `staff_token_ciphertext(p_token_id uuid) returns text` (chargé du tournoi seulement, sinon `FORBIDDEN`).
- TS : `encryptStaffToken(token: string, keyB64: string): Promise<string>` et `decryptStaffToken(ciphertext: string, keyB64: string): Promise<string>` (Web Crypto AES-GCM, IV 12 octets) ; clé absente ou invalide → création sans chiffré et message « Réaffichage indisponible » à la place du lien dans la liste.
- UI : chaque accès de la liste a « Afficher le lien et le QR » (déchiffre côté serveur, rendu dans une boîte repliable, en-tête `no-store`) ; écran `/staff` d'un staff complet = accueil + écran d'attente des scores.
- [ ] **Step 1: Tests** : chiffrer/déchiffrer aller-retour ; mauvais clé → erreur ; format `v1.` ; db : staff `full` peut `check_in_team` et `add_onsite_team` ; chargé 57 → `staff_token_ciphertext` d'un jeton du 54 → `FORBIDDEN` ; `anon`/staff → refus.
- [ ] **Step 2:** FAIL. **Step 3:** implémenter. **Step 4:** `pnpm test:unit && pnpm test:db && pnpm build`. **Step 5: Commit** `feat: accès staff complet et lien réaffichable`

---

### Task 6: Modèle Excel vierge et import des équipes

**Files:** `src/lib/registration/excel-template.ts` (description pure des colonnes), `src/components/registration/ExcelTemplateButton.tsx`, `src/components/registration/ExcelImport.tsx`, `src/app/espace/tournois/[id]/equipes/import/*`, `supabase/migrations/20261204000820_team_import.sql`, tests.

**Interfaces:**
- `TEMPLATE_COLUMNS` : une ligne par joueur·se ; colonnes équipe (nom d'équipe, catégorie [liste déroulante des catégories du tournoi], structure, référent nom/e-mail/téléphone) répétées sur chaque ligne d'une même équipe, puis colonnes joueur·se (nom, prénom, date de naissance JJ/MM/AAAA, genre [F/M/X], n°, voie, code postal, ville, autorisation parentale [oui/non], droit à l'image [oui/non], affiliation [licence/ufopass/aucune], n° de licence). Feuille « Consignes » en français. **Aucune donnée d'équipe.**
- `parseTemplateRows(rows: unknown[][], categories): { teams: ImportTeam[]; errors: { row: number; message: string }[] }` — pur ; dates Excel numériques et texte JJ/MM/AAAA acceptées ; lignes vides ignorées ; plafond 2 000 lignes.
- Flux : choisir le fichier → lecture navigateur → compte rendu (équipes trouvées, erreurs par ligne) → case « J'atteste détenir les autorisations… » → « Importer » → action serveur qui revalide chaque équipe (`registrationFormSchema`) et appelle `import_teams(p_tournament_id uuid, p_teams jsonb)` (chargé ; **tout ou rien** dans une transaction ; statut `confirmed`, `registered_via = 'import'`, attestation horodatée, QPV/ZRR null faute de coordonnées).
- [ ] **Step 1: Tests** : en-têtes du modèle exacts ; aucune ligne de données ; `parseTemplateRows` : regroupement par nom d'équipe, date numérique Excel → ISO, catégorie inconnue → erreur ligne, colonnes manquantes → erreur globale, 2 001 lignes → refus ; db : `import_teams` tout ou rien (une équipe invalide → aucune créée), chargé 57 → `FORBIDDEN`.
- [ ] **Step 2:** FAIL. **Step 3:** implémenter. **Step 4:** checks + build + db. **Step 5: Commit** `feat: modèle Excel vierge et import des équipes`

---

### Task 7: Inscription individuelle (base + page publique)

**Files:** `supabase/migrations/20261204000830_free_agents.sql`, `src/app/t/[slug]/inscription/*` (choix équipe / seul·e), `src/components/registration/SoloForm.tsx`, `src/lib/registration/forms.ts`, tests.

**Interfaces:**
- Table `free_agents` : mêmes champs qu'un·e joueur·se (dont coordonnées et QPV/ZRR) + `tournament_id`, `category_id`, contact (`contact_name`, `contact_email`, `contact_phone` — responsable légal si mineur·e, sinon la personne), `consent_attested_at`, `status ('available','assigned','withdrawn')`, `team_id null`, `idempotency_key unique`. Aucun `anon` ; lecture/écriture chargé.
- `submit_free_agent(p_tournament_slug text, p_idempotency_key uuid, p_agent jsonb) returns jsonb` — `service_role` uniquement, mêmes règles que l'inscription d'équipe (fenêtre ouverte, catégorie, consentements, attestation) ; plafond : un·e joueur·se seul·e ne compte pas dans `maxTeams`.
- Page : d'abord deux grands choix « Inscrire une équipe complète » / « M'inscrire seul·e et jouer avec d'autres » ; seul·e → formulaire d'une personne + contact + attestation ; même protection (champ piège, limite d'envois).
- [ ] **Step 1: Tests** : mineur·e sans contact ou sans attestation → refus ; inscription valide → `available` ; idempotence ; `anon` → 42501 ; formulaire : schéma solo (champs requis, mineur·e ⇒ contact).
- [ ] **Step 2:** FAIL. **Step 3:** implémenter. **Step 4:** checks + db + build. **Step 5: Commit** `feat: inscription individuelle`

---

### Task 8: Proposition automatique d'équipes (choix B)

**Files:** `src/domain/tournament/team-proposal.ts`, `supabase/migrations/20261204000840_free_agent_teams.sql`, `src/app/espace/tournois/[id]/equipes/libres/*`, tests.

**Interfaces:**
- `proposeTeams(agents: { id: string; categoryId: string }[], minPlayers: number, maxPlayers: number): { categoryId: string; members: string[] }[]` — par catégorie : `k = floor(n / minPlayers)` équipes (au moins 1 si `n ≥ 1`), joueur·ses répartis au tour par tour (tailles différant d'au plus 1), aucune équipe > `maxPlayers` (sinon une équipe de plus) ; ordre stable par date d'inscription.
- `create_teams_from_free_agents(p_tournament_id uuid, p_groups jsonb) returns int` — chargé ; vérifie que chaque joueur·se est `available` et de la catégorie du groupe ; crée les équipes « Équipe libre N » (N suivant) `confirmed`, copie les joueur·ses dans `players`, passe les `free_agents` en `assigned` ; tout ou rien.
- UI « Joueur·ses seul·es » : liste par catégorie, bouton « Proposer des équipes », aperçu modifiable (déplacer un·e joueur·se d'un groupe à l'autre, renommer), « Valider la composition ».
- [ ] **Step 1: Tests** : 12 joueur·ses, min 5, max 8 → 2 équipes de 6 ; 4 joueur·ses, min 5 → 1 équipe de 4 ; 17, min 5, max 6 → 3 équipes (6,6,5) ; deux catégories jamais mélangées ; aucun doublon ni perte ; db : joueur·se déjà `assigned` → `FREE_AGENT_UNAVAILABLE`, aucun changement ; chargé 57 → `FORBIDDEN`.
- [ ] **Step 2:** FAIL. **Step 3:** implémenter. **Step 4:** checks + db + build. **Step 5: Commit** `feat: proposition automatique d'équipes depuis les joueur·ses seul·es`

---

### Task 9: Parcours bout-en-bout et mise en production

- [ ] **Step 1:** Étendre `tests/e2e/tournament-flow.spec.ts` : inscription individuelle ×5 → proposition → validation → équipe visible ; téléchargement du modèle Excel (fichier reçu, en-têtes présents) ; import d'un petit fichier fixture ; staff « complet » ; réaffichage du lien. Exécuter sur Supabase local → PASS (avec `STAFF_TOKEN_KEY` de test).
- [ ] **Step 2:** Production : appliquer les migrations `…0800` à `…0840` (API de gestion), charger QPV/FRR avec `scripts/load-priority-areas.ts` (accès réseau aux jeux de données officiels à autoriser au moment voulu), vérifier les droits ; documenter `STAFF_TOKEN_KEY` (32 octets aléatoires en base64) dans `docs/deploiement.md`.
- [ ] **Step 3: Commit** `test(e2e)+docs: module 2 bis`

---

## Hors de ce plan
Statistiques complètes (module 6) — seuls les compteurs QPV/ZRR de l'onglet Équipes sont livrés ici ; e-mails (Resend en attente).
