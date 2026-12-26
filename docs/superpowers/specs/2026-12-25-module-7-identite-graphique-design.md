# Module 7 — Identité graphique

- Date : 2026-12-25
- Statut : validé par le porteur (2026-12-25), élargi le même jour à la refonte de tout le site (§ 6.9 à 6.12)
- Parent : `2026-11-30-plateforme-tournois-ufostreet-design.md` (§ 14 charte, § 16 retours, § 17 réservation du module 7).
- Maquettes validées : https://claude.ai/artifact/L5vQxSHJzGguHnT1rJtjDm (badges, place des logos V3, boîte à outils
  urbaine, Mon espace, création, onglets du chargé, page publique, bas de page). Copie du code des
  maquettes : `docs/superpowers/specs/module-7-maquettes/` (référence visuelle, pas du code à copier tel quel).

Mentions : **[Décidé]** = choisi par le porteur ; **[Mon choix]** = décision du concepteur, à corriger si besoin.

## 1. Intention

Que le site et tous ses documents « transpirent » UFOLEP et UFOSTREET. Double objectif, à garder
en tête pour chaque décision : **[Décidé]**

1. **Reconnaissance du dispositif** : un·e jeune, un partenaire ou un financeur doit reconnaître
   au premier coup d'œil un dispositif UFOLEP.
2. **Documents officiels** : les PDF, exports et bilans doivent avoir l'allure de documents
   institutionnels, présentables à un financeur.

## 2. Objectifs

1. **Bandeau des logos** en haut de toutes les pages et de tous les documents : UFOLEP national
   (coin gauche) et UFOLEP 54 (coin droit), toujours, quoi qu'il arrive. **[Décidé]**
2. **Logo de la structure organisatrice**, téléversé par le chargé pour son tournoi (un autre
   comité, la Ligue de l'enseignement…), au centre du bandeau, mis en avant. **[Décidé]**
3. **Affiche du tournoi**, téléversée par le chargé, en image ou en PDF ; visible dans la liste
   des tournois et mise en avant sur la page publique du tournoi. **[Décidé]**
4. **Logos UFOSTREET League / UFOSTREET** selon le type de page (§ 6.3). **[Décidé]**
5. **Nouveaux badges de fidélité** animés, aux couleurs UFOSTREET, paliers 1, 2, 3, 4, 5, 7, 10.
   **[Décidé]**
6. **Documents habillés** : PDF, exports Excel et bilans aux couleurs du dispositif. **[Décidé]**
7. **Refonte de tout le site** dans un style « urbain » fidèle aux logos UFOSTREET : attrayant,
   travaillé, professionnel, du public jusqu'à l'administration, bas de page compris. **[Décidé]**
8. **Mon espace du chargé** transformé en tableau de bord. **[Décidé]**
9. **Suppression d'un tournoi** par le chargé, en cas d'erreur. **[Décidé]**

## 3. Non-objectifs

- Refonte de la page d'accueil : ses photos, couleurs et son grand logo sont conservés ; elle
  reçoit seulement le bandeau, l'en-tête et le bas de page communs, et les pièces de la boîte à
  outils là où elles remplacent l'existant. **[Décidé]**
- Couleurs nouvelles : la palette reste celle du § 14 du parent (noir #111111, blanc, jaune
  #FFD400, rouge #E4002B ; Bebas Neue / Inter). **[Décidé]**
- Logo départemental différent selon le comité : l'UFOLEP 54 est affiché partout, y compris pour
  le tournoi d'un autre comité ; l'autre comité met son logo en logo de structure. **[Décidé]**
- Gamification (radar, nouveaux badges, etc.) : module 8. Les badges validés ici pourront y être
  retouchés. **[Décidé]**
- Badges dans les PDF ou les exports : ils restent réservés aux pages du chargé (règle du 6c).
  **[Mon choix]**
- Logo au format SVG pour la structure (risque de script dans un fichier téléversé, et exceljs /
  pdfmake ne le lisent pas) : PNG, JPEG ou WebP uniquement. **[Mon choix]**

## 4. Contraintes

- Cloudflare Workers, 10 ms de CPU par requête : aucun traitement d'image côté serveur. Réduction
  d'images et conversion du PDF en image se font **dans le navigateur**.
- Les PDF (pdfmake) et les Excel (exceljs) sont déjà produits dans le navigateur ; pdfmake et
  exceljs n'acceptent que PNG et JPEG : les logos fournis au code sont en PNG.
- Les Server Actions sont limitées à 3 Mo (`next.config.ts`) : l'affiche PDF, souvent plus
  lourde, est envoyée **directement du navigateur vers le stockage** Supabase (règles d'accès
  existantes du bucket `tournament-assets` : `can_manage_tournament`).
- Tournoi archivé : en lecture seule (6c) ; logo et affiche ne sont plus modifiables.
- Lisibilité : contraste du texte ≥ 4.5:1 ; animations coupées si l'appareil demande moins
  d'animations ; versions fixes à l'impression.
- Fichiers des logos UFOLEP petits (567 px et 273 px de large) : suffisants à l'écran et sur A4
  à leur taille d'usage (≤ 4 cm) ; à remplacer si une version plus grande arrive.

## 5. Approches

**Logos UFOLEP et UFOSTREET : où les stocker.**
- (a) Fichiers fixes dans le code (`public/brand/`). Simple, toujours présents, aucun réglage.
- (b) Téléversés par l'architecte dans l'administration. Souple, mais un oubli ou une erreur
  retire un logo « incontournable ».
- **Retenue : (a)** **[Mon choix]**. Les logos ne doivent jamais manquer ; un changement de logo
  est rare et passe par une mise à jour du site. Le champ « logo » de l'administration des
  dispositifs n'est plus utilisé par l'en-tête (voir § 6.3).

**Affiche en PDF.**
- (a) Convertir la première page en image dans le navigateur au moment du téléversement (pdf.js
  chargé seulement sur ce formulaire) et garder le PDF d'origine en téléchargement.
- (b) Garder le PDF seul et afficher une vignette générique « Affiche (PDF) ».
- (c) Refuser le PDF et demander une image.
- **Retenue : (a)** **[Mon choix]** : le porteur veut le PDF accepté (**[Décidé]**) et l'affiche
  visible en vignette ; (b) perd la vignette, (c) contredit la demande.

**Badges animés.**
- (a) Dessin vectoriel (SVG) animé dans le composant React, version fixe par la même source.
- (b) Fichiers GIF.
- **Retenue : (a)** **[Mon choix]** : net à toutes les tailles, léger, version fixe et arrêt des
  animations sans second fichier ; rendu équivalent à un GIF pour l'utilisateur.

## 6. Conception

### 6.1 Fichiers des logos

Déjà déposés dans `public/brand/` (PNG, fond transparent) :

| Fichier | Usage |
|---|---|
| `ufolep-couleur.png`, `ufolep-noir.png`, `ufolep-blanc.png` | UFOLEP national. Noir et blanc créés à partir de la couleur (fourni seul) ; validés par le porteur. |
| `ufolep54-couleur.png`, `ufolep54-noir.png`, `ufolep54-blanc.png` | UFOLEP Meurthe-et-Moselle (fournis par le porteur ; ne pas utiliser la version de l'affiche 2026). |
| `ufostreet-league-blanc.png`, `ufostreet-league-noir.png` | UFOSTREET League. |
| `ufostreet-blanc.png`, `ufostreet-noir.png` | UFOSTREET. |

Les versions blanches ne servent pas dans la V3 retenue ; elles sont conservées pour un usage sur
fond noir (écran géant, § 6.3).

### 6.2 Bandeau des logos (V3) **[Décidé]**

- Bande **blanche**, pleine largeur, tout en haut de chaque page, au-dessus de l'en-tête noir
  actuel (qui garde son trait jaune).
- Logos UFOLEP **en couleur**. UFOLEP national dans le coin gauche, UFOLEP 54 dans le coin droit.
  Le 54 est un peu plus haut que le national, pour que le mot « ufolep » ait la même taille dans
  les deux et que « Meurthe-et-Moselle » soit lisible (maquette : 40 px et 50 px de haut sur
  ordinateur). Sobres, mais bien visibles : opacité pleine.
- **Logo de la structure** (s'il existe, pages d'un tournoi uniquement) : centré, sans fond,
  nettement plus grand (maquette : 74 px de haut). Le fond blanc garantit sa lisibilité quelles
  que soient ses couleurs.
- Sans logo de structure : le centre reste vide ; les logos UFOLEP restent dans les coins.
- Téléphone : même disposition, tailles réduites (**[Mon choix]** : environ 60 %), le logo de la
  structure garde la plus grande taille ; aucun défilement horizontal à 320 px de large.
- Les logos portent un texte alternatif (« UFOLEP », « UFOLEP Meurthe-et-Moselle », nom de la
  structure saisi par le chargé ou « Structure organisatrice »).
- Bandeau masqué à l'impression des pages web (comme l'en-tête aujourd'hui) **[Mon choix]** :
  les documents imprimables officiels sont les PDF, qui ont leur propre bandeau.

### 6.3 Logos UFOSTREET selon les pages **[Décidé]**

| Pages | Sous le bandeau |
|---|---|
| Générales : accueil, liste des tournois, Mon espace, administration, Saison, connexion | En-tête noir avec **un seul** logo UFOSTREET League (blanc), cliquable vers l'accueil. Le lettrage « UFO STREET LEAGUE » à côté du logo disparaît (doublon). |
| Accueil | Inchangé à part le bandeau et l'en-tête ci-dessus : photos, couleurs et grand logo de l'accueil conservés. |
| Propres à un tournoi : page publique et ses sous-pages, inscription, live, statistiques, onglets du chargé | En-tête avec le logo UFOSTREET League, **et** logo UFOSTREET (blanc) dans le haut de la page du tournoi, à côté du nom et de l'affiche. |
| Pages du staff (`/staff/…`) | Traitées comme les pages d'un tournoi **[Mon choix]**. |
| Écran géant | **[Mon choix]** Bandeau blanc compact (logos UFOLEP + structure), puis l'écran actuel ; logo UFOSTREET blanc dans son titre. |

Les pages générales autres que l'accueil n'affichent pas de second grand logo League : le titre de
la page en tient lieu (retour du porteur sur la maquette C).

### 6.4 Logo de la structure et affiche : saisie par le chargé

- **Où** : formulaire de création du tournoi, et onglet Infos du tournoi. Les deux champs sont
  **facultatifs** **[Mon choix]**, modifiables et supprimables **jusqu'à l'archivage**
  **[Mon choix, aligné sur l'option qualifiante du 6c]**.
- **Logo de la structure** : PNG, JPEG ou WebP au départ ; réduit dans le navigateur à 600 px de
  large au plus et 1 Mo au plus, et **enregistré en PNG** (transparence gardée) pour que les PDF et
  les Excel puissent l'utiliser **[Mon choix]**. Champ texte « Nom de la structure » (texte
  alternatif, 120 caractères max, facultatif).
- **Affiche** : image (PNG, JPEG, WebP) ou PDF.
  - Image : réduite dans le navigateur à 1 600 px de haut au plus, 1 Mo au plus (WebP).
  - PDF : 10 Mo au plus. Première page rendue en image dans le navigateur (même réduction) ;
    l'image sert partout à l'affichage, le PDF d'origine est proposé en téléchargement
    (« Télécharger l'affiche (PDF) »). PDF protégé ou illisible : message clair, rien n'est
    enregistré.
- **Stockage** : bucket `tournament-assets`, sous le dossier du tournoi (chemins
  `<tournoi>/logo-<horodatage>.<ext>`, `<tournoi>/affiche-<horodatage>.webp`,
  `<tournoi>/affiche-<horodatage>.pdf`). Le bucket accepte en plus `application/pdf` et sa
  limite passe à 10 Mo ; les limites propres à chaque usage restent vérifiées par l'application
  (plan du site : 2 Mo inchangé). Remplacer ou supprimer efface l'ancien fichier.
- **Base** : colonnes nouvelles sur `tournaments` : chemin du logo, nom de la structure, chemin de
  l'image de l'affiche, chemin du PDF de l'affiche (nul si l'affiche est une image). Lecture
  publique de ces colonnes (comme `site_plan_path`). Écriture par une fonction de la base
  réservée à `can_manage_tournament`, refusée si le tournoi est archivé, qui vérifie que les
  chemins sont dans le dossier du tournoi.
- **Création** : le tournoi est d'abord créé, puis les fichiers sont envoyés dans son dossier. Si
  l'envoi échoue, le tournoi reste créé et un message invite à réessayer depuis l'onglet Infos
  **[Mon choix]**.
- **Duplication de tournoi** : logo et nom de la structure sont recopiés, le logo par une **copie
  du fichier** dans le dossier du nouveau tournoi (supprimer l'un n'efface pas l'autre) ;
  l'affiche **non** (propre à chaque événement) **[Mon choix]**.

### 6.5 Affiche : où elle apparaît

- **Liste des tournois** (accueil, section Tournois) : vignette de l'affiche sur chaque carte.
  Sans affiche : une des photos d'accueil du dispositif, choisie de façon stable d'après le
  tournoi **[Mon choix]**.
- **Page publique du tournoi** : affiche en grand à côté du nom (maquette V3), cliquable pour la
  voir en entier ; lien de téléchargement si un PDF existe.
- **Partage sur les réseaux** : image d'aperçu de la page publique = affiche ; sinon logo
  UFOSTREET **[Mon choix]**.

### 6.6 Badges de fidélité **[Décidé]**

Remplacent le dessin du 6c (mêmes données, mêmes pages, mêmes libellés « N UFOSTREET déjà
fait(s) ») ; référence visuelle : planche « Badges de fidélité » de la maquette.

- **Paliers : 1, 2, 3, 4, 5, 7, 10.** Les paliers 15 et 20 sont supprimés ; 10 et plus de
  participations passées → badge 10.
- **Identité commune** : noir, jaune #FFD400, rouge #E4002B, chiffre en Bebas Neue, étiquette
  inclinée « UFOSTREET » en bas du badge.
- **Progression** : forme (rond → hexagone → étoile → soleil), métal (aplat → or au 5), anneaux,
  puis **étoiles en orbite** sur une orbite inclinée qui passent **devant puis derrière** le badge
  (masquées et plus pâles derrière), comme une lune autour de la Terre :

| Palier | Forme | Étoiles en orbite | Autres effets |
|---|---|---|---|
| 1 | rond jaune cerclé de noir | aucune | reflet qui traverse |
| 2 | rond jaune, anneau rouge | aucune | reflet |
| 3 | hexagone noir, bord jaune | 1 | reflet |
| 4 | hexagone noir, bord rouge | 2 | reflet |
| 5 | hexagone or, étiquette rouge | 3 | reflet |
| 7 | étoile jaune à 12 branches qui tourne | 4, plus rapides | reflet |
| 10 | soleil : rayons et couronne qui tournent en sens inverse, chiffre qui change de couleur (jaune, rouge, blanc), halo qui pulse | 4 + 3 sur une seconde orbite croisée | reflet |

- **Écran** : animé. **Impression** et appareils réglés pour réduire les animations : version
  fixe (étoiles posées sur leur orbite, aucun mouvement). Les mouvements le long de l'orbite ne
  s'arrêtent pas par une règle CSS : la version fixe doit être obtenue par le composant lui-même
  (pas d'animation rendue), à l'impression comme quand l'appareil demande moins d'animations.
- Taille d'usage inchangée (28 px dans les listes) ; le badge reste lisible à cette taille.
- **Badge « Autre département »** : étiquette noire bordée de jaune, épingle de carte jaune,
  lettrage Bebas Neue, légèrement inclinée ; distincte des badges numérotés.

### 6.7 PDF **[Décidé]**

Tous les PDF du site (fiches équipes, fiche d'inscription, palmarès, fiches ateliers, grille
générale, bilan) :

- **En-tête** : rangée des trois logos comme le bandeau V3 (UFOLEP couleur à gauche, structure au
  centre plus grande, UFOLEP 54 couleur à droite), puis trait jaune, puis ligne de titre avec le
  logo UFOSTREET noir à gauche du titre et le logo UFOSTREET League noir à droite.
- **Pied de page** : « Fais vivre le ballon » en Bebas Neue à gauche, numéro de page à droite.
- **Touche jaune** : trait sous l'en-tête et en-têtes de tableaux ; le reste lisible en noir et
  blanc (le jaune imprimé en gris clair ne porte jamais seul une information).
- Contenu des documents inchangé.

### 6.8 Exports Excel et bilans **[Décidé]**

- **Exports** (clôture, tableau de bord de saison) : lignes de titre en haut avec les logos
  UFOLEP, UFOLEP 54, structure (si tournoi) et le titre du document ; ligne d'en-têtes de colonnes
  en noir sur jaune ; colonnes et données inchangées.
- **Modèle d'import des inscriptions** : seule la couleur de la ligne d'en-têtes change ; aucune
  ligne ajoutée, l'import doit continuer à lire les fichiers déjà remplis **[Mon choix]**.
- **Bilans** : même en-tête et même pied de page que les PDF (§ 6.7).

### 6.9 Boîte à outils urbaine **[Décidé]**

Pièces communes à toutes les pages (planche « Boîte à outils urbaine ») ; remplace la consigne
antérieure « espaces plus sobres » (§ 16 du parent), annulée par le porteur le 2026-12-25.

- **Titres** : Bebas Neue (lettrage des logos) pour tous les titres ; mot clé souligné d'un **coup
  de pinceau jaune** sur les grands titres ; numéros d'étape en **contour** (01, 02…) ; sous-titres
  soulignés d'un trait jaune épais. Texte courant en Inter.
- **Boutons** : principal jaune à bord noir et **ombre décalée** (« sticker ») ; secondaire noir à
  ombre jaune ; neutre à contour noir ; danger rouge. Au survol, le bouton « s'enfonce » ; focus
  clavier visible ; hauteur ≥ 44 px ; libellés en Bebas Neue.
- **Étiquettes de statut** inclinées comme le tag « UFOSTREET » : Brouillon (pointillé), Inscriptions
  ouvertes (jaune), Inscriptions closes (noir/jaune), En cours (rouge + point), Terminé (noir), Archivé
  (gris). Toujours le mot avec la couleur.
- **Chiffres clés** : grands chiffres Bebas, cadre noir et bande de couleur en haut ; une tuile peut
  être noire texturée pour le chiffre phare. **Graphiques** : barres jaunes ou noires cerclées de noir,
  valeurs en Bebas (statistiques, saison, bilans).
- **Formulaires** : libellés Bebas, champs à bord noir épais, focus jaune large ; choix courts
  (oui/non, type d'événement) en gros boutons plutôt qu'en pastilles ; sections numérotées en cartes.
- **Onglets** : actif en bloc jaune ; sur fond noir dans le haut des pages de tournoi.
- **Parcours de préparation** : la liste « Préparation du tournoi » devient une rangée de 5 étapes
  cliquables (fait = rond jaune coché, à faire = rond pointillé numéroté).
- **Fonds** : plus de gris uni. Haut de page noir avec **texture « mur »** discrète
  (`public/brand/texture-mur.png`, motif répété ; pinceau : `public/brand/pinceau-jaune.png`) (grain proche de
  celui des logos) ; contenu sur blanc cassé (#F5F4F0) ; cartes blanches à bord noir de 2 px et
  ombre décalée noire.
- **Pages vides** : titre, phrase qui dit quoi faire, bouton pour le faire.
- **Contrastes** ≥ 4.5:1 ; texture purement décorative ; animations coupées si l'appareil le demande.

### 6.10 Pages refaites **[Décidé]**

Toutes les pages prennent la boîte à outils. Celles dessinées servent de modèle aux autres :

- **Mon espace (chargé)** : haut noir avec « Bonjour <prénom> », rôle et comité en étiquette,
  boutons « Créer un tournoi » et « Tableau de saison » ; 4 chiffres clés de la saison (tournois,
  équipes inscrites, inscriptions à valider, jeunes touchés) ; « Mes tournois » en **cartes** (affiche
  ou logo UFOSTREET, date en grand, statut, barre de préparation n/5, prochaine étape, boutons
  Ouvrir / Page publique) avec filtres À venir / Terminés / Archivés ; bloc **« À faire maintenant »**
  (inscriptions en attente, planning à publier, qualification nationale à confirmer… avec lien
  direct) ; bloc « Votre saison » (filles, QPV, fidèles en barres). Vouvoiement dans les espaces.
  Un·e architecte garde ses entrées vers l'administration dans le même style.
- **Création de tournoi** : 4 blocs numérotés (L'événement, Dates et lieu, Visuels, Finale
  nationale) ; zones de dépôt pour le logo et l'affiche ; **aperçu en direct** de la carte du tournoi
  à droite.
- **Onglets du chargé** : haut noir texturé avec affiche, logo UFOSTREET, statut, nom, résumé,
  boutons Page publique et Table de marque ; onglets sur la bande noire ; parcours de préparation ;
  équipes en cartes (numéro en grand, statut, badges, actions en boutons) et filtres en pastilles ;
  les autres onglets (Infos, Catégories, Ateliers, Format, Inscriptions, Planning, Plan du site,
  Staff, Résultats, Statistiques) suivent le même habillage.
- **Page publique d'un tournoi** : haut noir avec logo UFOSTREET, ville en très grand, date et lieu en
  étiquettes, description, gros bouton « Inscrire mon équipe » et nombre d'équipes, affiche inclinée
  et lien PDF ; rubriques (Le tournoi, Planning, Classement, Statistiques, Plan du site) sur une bande
  jaune ; classement en tableau habillé (1er surligné) ; bloc « En direct » pendant le tournoi.
- **À habiller sur le même modèle** : sous-pages publiques (planning, classement, finale, équipe,
  atelier, statistiques), inscription, écran géant, table de marque et pages du staff, saison,
  administration (menu latéral compris), connexion, demande d'accès, page introuvable, messages
  d'erreur et de confirmation.

### 6.11 Bas de page **[Décidé]**

Sur toutes les pages (sauf écran géant) : fond noir texturé, trait jaune en haut.
- Quatre colonnes : logo UFOSTREET League + « Fais vivre le ballon » en étiquette + phrase du
  dispositif ; « Le dispositif » (Tous les tournois, Comment ça marche, Organiser un tournoi, Se
  connecter) ; « Contact » (UFOLEP Meurthe-et-Moselle, 03 83 28 70 28, Instagram @ufolep54, Facebook
  Ufolep54) ; « Informations » (Mentions légales, Données personnelles, Accessibilité).
- Dernière ligne : **logo UFOLEP à gauche, logo UFOLEP 54 à droite** (versions blanches), phrase
  « UFOSTREET League, un dispositif de l'UFOLEP · © année » **centrée**.
- Les pages Mentions légales, Données personnelles et Accessibilité **n'existent pas** : leurs
  liens restent masqués tant que l'UFOLEP n'a pas fourni les textes **[Mon choix]**. Les contacts
  sont des réglages modifiables par l'architecte **[Mon choix]**.

### 6.12 Suppression d'un tournoi **[Décidé, règles : Mon choix]**

- Bouton « Supprimer le tournoi » (bouton danger) dans l'onglet Infos, pour qui gère le tournoi.
- Possible tant que le tournoi **n'a pas commencé** : brouillon, inscriptions ouvertes, inscriptions
  closes. Refusé dès « En cours », « Terminé » ou « Archivé » (données des statistiques, de la
  saison et des badges) : il reste l'archivage.
- Confirmation forte : fenêtre qui rappelle ce qui sera perdu (nombre d'équipes et de joueur·ses
  inscrits) et demande de **retaper le nom du tournoi**. Les équipes inscrites ne sont pas prévenues
  automatiquement : la fenêtre le dit.
- La base élargit sa règle actuelle (suppression des seuls brouillons) aux trois statuts ci-dessus ;
  suppression en cascade des données liées ; fichiers du tournoi (plan, logo, affiche) effacés du
  stockage. Retour à Mon espace avec un message « Tournoi supprimé ».

## 7. Ce qui reste au constructeur

- Le découpage en composants de la boîte à outils et le passage page par page (ordre libre,
  chaque page refaite doit garder ses fonctions et ses tests).
- L'organisation des mises en page Next.js pour que le bandeau reçoive le logo de structure sur
  les pages d'un tournoi sans être rendu deux fois.
- Le choix de la bibliothèque pdf.js et son chargement à la demande.
- Les tailles exactes à chaque largeur d'écran, dans l'esprit des maquettes.
- Le dessin précis des badges, fidèle à la planche validée (code de la maquette validée :
  `module-7-maquettes/Badge.dc.html`).
- Tests : bandeau avec et sans logo de structure, champs refusés hors formats et tailles, tournoi
  archivé en lecture seule, PDF d'affiche illisible, palier 10 pour 12 participations, version
  fixe à l'impression.
