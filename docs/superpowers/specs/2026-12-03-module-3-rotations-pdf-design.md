# Module 3 — Rotations, déroulé, plan du site, pages et PDF — Conception

Date : 2026-12-03. Document maître : `2026-11-30-plateforme-tournois-ufostreet-design.md` (§7, §10 « Module 3 », Annexe A). Ce document le précise ; en cas d'écart, celui-ci prime pour le module 3.

Repères : **[Décidé]** = choix du porteur ; **[Proposition]** = choix du concepteur, à corriger si besoin.

## 1. Intention

Le jour J, trois publics doivent savoir où aller et quand, **sur papier et sur écran** **[Décidé]** :
- **animateur·rices** : quelles équipes elles et ils reçoivent, à quel tour et à quelle heure ;
- **équipes** : où aller (atelier, terrain) et quand, contre qui ;
- **table de marque** : le placement de chaque équipe à chaque tour (grille complète), sur papier, téléphone ou ordinateur.

Le chargé de tournoi construit ce planning en quelques minutes : l'outil génère une rotation au moins aussi bonne que celles faites à la main aujourd'hui (Lunéville 2026), il l'ajuste si besoin, la publie, imprime les documents.

## 2. Objectifs, non-objectifs, anti-objectifs

**Objectifs**
- Générer la rotation de la phase préliminaire selon les contraintes du document maître (§10, ordre de priorité inchangé).
- Construire le déroulé horaire : tours, pauses, ruptures, 11 Story, temps forts (shows, inauguration, goûter).
- Ajuster à la main après génération, avec détection des conflits.
- Plan du site : image + position des ateliers.
- Pages consultables sans compte, chacune avec son QR code : page d'une équipe, page d'un atelier, grille globale **[Décidé]**.
- PDF A4 en un clic reprenant les mêmes vues **[Décidé]** + fiche d'inscription papier vierge.

**Non-objectifs (module 3)**
- Saisie des scores, classement, chronomètre, imprévus du jour J (module 4). Le module 3 crée les **rencontres** que le module 4 complétera.
- Phase finale (module 5).
- Distances entre ateliers (contrainte 6 du document maître, facultative) : non traitée.
- Glisser-déposer à la souris : remplacé par des échanges et déplacements par sélection (voir §6) **[Proposition]**.

**Anti-objectifs**
- Une rotation qui fait rencontrer deux fois les mêmes équipes alors qu'une solution sans répétition existe (cas Lunéville).
- Un planning modifié après publication sans que les documents imprimés puissent être repérés comme périmés (version + date sur chaque document).
- Des données personnelles sur les pages publiques ou les PDF (seuls numéros et noms d'équipes, catégories, ateliers, horaires).
- Un calcul côté serveur qui dépasse la limite de l'offre gratuite Cloudflare (10 ms de calcul par requête).

## 3. Contraintes

- Hébergement Cloudflare Workers (offre gratuite) : aucun calcul lourd côté serveur ; génération de rotation et fabrication des PDF **dans le navigateur** **[Décidé : approches B et A]**.
- Supabase : RLS partout, droits explicites, fonctions `security definer set search_path = ''`, journal d'audit sans données personnelles. Les migrations `…0700` à `…0850` sont en production : uniquement de nouvelles migrations (`20261205000900` et suivantes).
- Lecture publique comme les pages publiques existantes : uniquement pour un tournoi non brouillon, et seulement les équipes `confirmed`, `present`, `forfeit` (vue `public_teams`).
- Mobile d'abord pour les pages publiques ; ~100 téléphones, rafraîchissement 10 s au module 4 (ici les pages sont statiques une fois publiées).
- Thème du dispositif (UFOSTREET) appliqué aux pages et, autant que possible, aux PDF (couleurs, polices auto-hébergées).

## 4. Approches retenues

**Générateur de rotations**
- A. Construction fixe (méthode du tableau de championnat + carré latin) : exacte pour les cas réguliers, inadaptée aux équipes impaires, aux catégories multiples partageant les ateliers, aux tours plus nombreux que les ateliers.
- **B. Recherche locale dans le navigateur [Décidé]** : solution de départ gloutonne puis améliorations successives (échanges, recuit simulé ou équivalent) guidées par une fonction de coût qui pondère les contraintes dans l'ordre de priorité ; quelques secondes au plus ; graine aléatoire enregistrée (rejouable). Le serveur revérifie les règles strictes à l'enregistrement.
- C. Solveur d'optimisation (programmation linéaire en nombres entiers) : trop lourd pour Workers et pour un navigateur.

**PDF**
- **A. Fabrication dans le navigateur [Décidé]** : bouton « Télécharger le PDF », fichier immédiat, une page par équipe / par atelier, bibliothèque chargée à la demande (comme exceljs).
- B. Pages d'impression + « Imprimer » du navigateur : pas de vrai téléchargement en un clic.

**Découpage [Décidé]** : **3a** = générateur, déroulé, ajustement, publication ; **3b** = plan du site, pages publiques avec QR, PDF. Un plan d'implémentation par partie.

## 5. Modèle de données [Proposition]

Nouvelle migration `20261205000900_schedule.sql` (3a) :

- `schedules` (1 par tournoi) : `tournament_id` (pk, fk), `start_time time` (heure de début, jour = `tournaments.starts_on`, fuseau Europe/Paris), `round_minutes int` (1..240), `round_count int` (1..60), `target_end_time time null`, `odd_team_mode text` ('bye' | 'trio'), `seed bigint`, `status text` ('draft' | 'published'), `version int` (incrémentée à chaque publication), `published_at timestamptz null`, `updated_at`.
  - Défauts : `round_count` = nombre d'ateliers en rotation ; `round_minutes` = plus longue durée d'atelier + 2 min de changement, arrondie à la minute **[Proposition]** ; la durée propre de chaque atelier (`workshops.duration_minutes`) reste le temps de jeu, utilisé par le chronomètre au module 4.
- `schedule_breaks` (déroulé) : `id`, `tournament_id`, `after_round int` (0 = avant le premier tour), `kind text` ('rupture' | 'story' | 'show' | 'ceremony' | 'snack' | 'pause'), `label text`, `minutes int` (0..240), `sort_order`. Les ruptures et le 11 Story apparaissent comme blocs du déroulé ; le 11 Story « en parallèle » est un bloc d'information (minutes = 0) **[Proposition]**.
- `workshops` : + `in_rotation boolean not null default true` (ateliers de famille Rupture et 11 Story : `false` par défaut à la création ; modifiable dans l'onglet Ateliers).
- `matches` (rencontres) : `id`, `tournament_id`, `round int`, `workshop_id`, `category_id`, `team_a uuid`, `team_b uuid null`, `team_c uuid null` (rencontre à trois), `status text default 'planned'` (le module 4 ajoutera résultats et autres statuts), unicités : (`tournament_id`, `round`, `workshop_id`) ; une équipe au plus une fois par tour (contrainte vérifiée par la fonction d'enregistrement, éventuellement par une table d'index (`match_slots`: tournament_id, round, team_id) unique).
- Repos : une équipe sans rencontre à un tour est « au repos » (déduit, non stocké).

Fonctions :
- `save_schedule(p_tournament_id, p_settings jsonb, p_breaks jsonb, p_matches jsonb)` — chargé seulement ; tout ou rien ; vérifie : équipes du tournoi et éligibles (`confirmed`/`present`), même catégorie pour les équipes d'une rencontre, atelier du tournoi `in_rotation`, une rencontre par atelier et par tour, une équipe une fois par tour, numéros de tour dans 1..`round_count` ; remplace l'ensemble (statut repasse `draft` si déjà publié, sans perdre `version`). Refus si le tournoi est `finished`/`archived`, ou si des rencontres ont déjà un résultat (module 4 — prévoir le contrôle dès maintenant sur une colonne/indicateur que le module 4 utilisera).
- `publish_schedule(p_tournament_id)` / `unpublish_schedule` — chargé ; `version += 1`, `published_at = now()`.
- Lecture publique : vue(s) ou RPC `public_schedule(p_slug)` renvoyant déroulé + rencontres (numéros et noms d'équipes, ateliers, terrains, catégories) **uniquement si publié** et tournoi non brouillon ; aucun `anon` sur les tables.
- Audit : `schedule.saved`, `schedule.published`, `schedule.unpublished` (identifiants et compteurs seulement).

3b : migration `20261206000950_site_plan.sql` : `tournaments` ou table `site_plans` (`tournament_id`, `image_path`), `workshops` + `plan_x`, `plan_y` (0..1, position relative), bucket de stockage `tournament-assets` public en lecture (images de plan seulement), écriture chargé via action serveur avec contrôle de signature (png/jpeg/webp, ≤ 2 Mo) comme pour les logos.

## 6. Comportement

### 6.1 Générateur (3a)
Entrées : équipes éligibles groupées par catégorie, ateliers `in_rotation`, nombre de tours, mode impair, graine.
Contraintes dures : une rencontre par équipe et par tour ; une rencontre par atelier et par tour ; deux équipes de catégories différentes ne se rencontrent jamais ; en mode `trio`, une rencontre à trois uniquement sur un atelier dont la règle le permet (`ranking`, `cooperation`, `winners`, `contract` — pas `versus`) **[Proposition]**.
Contraintes pondérées, dans l'ordre : (1) chaque équipe passe au moins une fois sur chaque atelier, puis passages répartis à ±1 ; (4) pas deux fois le même adversaire ; (5) repos équilibrés (écart ≤ 1 entre équipes d'une même catégorie). La (2) et la (3) sont dures.
Capacité : si `Σ ⌈n_c / 2⌉ > ateliers` (ou `⌊n_c/2⌋` selon le mode impair), certaines équipes sont au repos à chaque tour ; l'outil l'affiche (« x équipes au repos par tour ») et équilibre les repos.
Si (1) est impossible (moins de tours que d'ateliers), l'outil l'indique avant de générer.
Qualité : rapport affiché après génération — adversaires rencontrés deux fois (nombre), passages par atelier min/max, repos min/max par équipe. **Critère d'acceptation** : sur la matrice Lunéville (16 équipes, 8 ateliers, 12 tours), 0 répétition d'adversaire, chaque équipe joue à chaque tour, 1 à 2 passages par atelier ; sur 8, 10, 12, 14 équipes (8 ateliers, tours = ateliers et tours = ateliers + 4) : 0 répétition quand c'est mathématiquement possible, contraintes (1) et (2)(3) toujours tenues ; temps de calcul < 5 s sur un ordinateur portable ordinaire, < 10 s sur un téléphone récent.
Le générateur est une fonction pure TypeScript (`src/domain/schedule/`), testée par Vitest, exécutée dans un Web Worker côté navigateur pour ne pas figer l'écran **[Proposition]**.

### 6.2 Déroulé (3a)
Onglet « Planning » de l'espace chargé : heure de début, durée d'un tour, nombre de tours, heure de fin souhaitée (facultative), blocs du déroulé (ajouter/ordonner/supprimer : après le tour n, type, libellé, minutes). Calcul des horaires de chaque tour ; si l'heure de fin dépasse l'heure souhaitée : alerte avec deux propositions chiffrées (durée de tour réduite à X min ; Y tours de moins).
Préremplissage : ruptures selon `settings.ruptures` (réparties régulièrement), bloc 11 Story si `settings.storyChallenge`.

### 6.3 Ajustement manuel (3a)
Grille tours × ateliers (une case = une rencontre). Actions : sélectionner deux équipes d'un même tour → **échanger** ; sélectionner une rencontre → **déplacer** vers un atelier libre du même tour ou **échanger** avec une autre rencontre du même tour ; mettre une équipe au repos / la faire jouer contre une équipe au repos. Les conflits (répétition d'adversaire, atelier jamais visité, déséquilibre de repos, catégories mêlées = interdit) sont signalés en temps réel sur la grille ; les violations dures bloquent l'enregistrement. Annuler / rétablir dans la session.
Équipes ajoutées ou passées forfait après génération : bandeau « Le planning ne correspond plus aux équipes inscrites » avec « Régénérer » (confirmation) ou ajustement manuel.

### 6.4 Publication (3a)
« Publier le planning » rend les pages publiques visibles (3b) et fige une version (n° et date affichés sur pages et PDF). Toute modification ultérieure repasse en brouillon jusqu'à republication ; les pages publiques montrent la dernière version publiée **[Proposition : conserver une copie publiée]** — à défaut, dépublier pendant la modification. Le constructeur choisit la solution la plus simple qui garantit qu'aucune page publique ne montre un planning à moitié modifié.

### 6.5 Plan du site (3b)
Onglet « Plan du site » : téléverser une image (png/jpeg/webp ≤ 2 Mo, signature vérifiée), placer chaque atelier par clic (repère numéroté), déplacer, retirer. Affichage du plan avec repères sur les pages publiques (atelier en surbrillance sur la page d'équipe/atelier).

### 6.6 Pages publiques avec QR (3b) [Décidé]
Sous `/t/[slug]/planning` :
- **Grille globale** : tours × ateliers, horaires, pauses ; filtre par catégorie ; lisible sur téléphone (défilement horizontal de la grille seule, tours en lignes) et sur ordinateur.
- **Page d'équipe** `/t/[slug]/equipe/[numero]` : tour par tour heure, atelier, terrain, adversaire ; **prochaine station** mise en avant (selon l'heure actuelle, fuseau Europe/Paris, le jour du tournoi) ; repos et pauses intercalés ; plan.
- **Page d'atelier** `/t/[slug]/atelier/[id]` : tour par tour heure, équipe A contre équipe B ; pauses ; plan.
- Chaque page a son QR code (affichable et téléchargeable) ; l'espace chargé propose une planche de QR (toutes les équipes, tous les ateliers).
- Visible seulement si le planning est publié et le tournoi non brouillon ; sinon « Planning pas encore publié ».

### 6.7 PDF A4 (3b) [Décidé : générés dans le navigateur]
Depuis l'onglet Planning (chargé) et, pour la feuille d'équipe et la fiche d'atelier, depuis les pages publiques :
- **Feuille de rotation par équipe** : en-tête (événement, date, lieu, n° et nom d'équipe, catégorie), tableau tour / horaire / terrain / activité / adversaire, pauses intercalées, QR vers la page de l'équipe. Une équipe ou toutes (une page par équipe).
- **Fiche par atelier** : en-tête (atelier, terrain, éducateur·rices, barème rappelé en une ligne), tableau tour / horaire / équipe A contre équipe B / cases vides de score, pauses intercalées, QR vers la page de l'atelier. Un atelier ou tous.
- **Planning global** : grille tours × ateliers en A4 paysage (plusieurs pages si nécessaire, en-têtes répétés), une grille par catégorie ou tout ensemble.
- **Fiche d'inscription papier** : vierge, reprend les champs du formulaire d'équipe selon les réglages du tournoi (comme le modèle Excel), sans aucune donnée d'équipe.
- Pied de page : « Planning version N du JJ/MM/AAAA HH:MM » + nom du tournoi ; numéros de page.
Polices du thème intégrées (accents français), couleurs du dispositif ; noir et blanc lisible.

## 7. Sécurité et RGPD
- Pages et PDF : aucune donnée personnelle de joueur·se ; noms d'équipes seulement (déjà publics).
- `save_schedule`, `publish_schedule` : `authenticated` + `can_manage_tournament` ; aucun droit `anon` sur les nouvelles tables ; lecture publique par RPC/vues filtrées.
- Le staff (lien sans compte) voit la grille dans `/staff` (lecture seule) — utile hors réseau public **[Proposition]**.

## 8. Laissé au constructeur
- Algorithme exact de recherche locale et pondérations, sous réserve des critères d'acceptation §6.1.
- Bibliothèque PDF (contrainte : chargée seulement dans le navigateur, polices avec accents, QR intégrables — le paquet `qrcode` est déjà présent).
- Détails de la grille d'édition (rendu, raccourcis), dans le respect des actions listées §6.3.
- Mécanisme exact de « version publiée » (§6.4).
- Découpage en tâches de chaque plan (3a, 3b).
