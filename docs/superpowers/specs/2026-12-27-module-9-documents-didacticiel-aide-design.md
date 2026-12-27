# Module 9 — Documents, didacticiel et aide

- Statut : en attente de validation par le porteur
- Spécification mère : `2026-11-30-plateforme-tournois-ufostreet-design.md`
- S'appuie sur : toutes les spécifications de modules (même dossier), l'identité graphique (module 7), les espaces architecte (`/admin`) et chargé (`/espace`)

## 1. Intention

Rendre le site **compréhensible et transmissible** :
- par un partenaire technique ou un développeur qui reprend le site (document technique) ;
- par un financeur ou un partenaire qu'il faut convaincre (présentation) ;
- par un·e chargé·e de tournoi ou l'architecte qui découvre le site (didacticiel) ;
- par un·e chargé·e de tournoi qui bloque sur un point (aide).

Le site est présenté pour ce qu'il est : **un outil national, au-delà d'un événement** (décision du porteur, 2026-12-27).

## 2. Objectifs, non-objectifs, anti-objectifs

**Objectifs**
1. Un **document technique** (PDF) téléchargeable depuis l'espace architecte (§ 4).
2. Une **présentation** (PowerPoint) pour financeurs et partenaires, téléchargeable depuis l'espace architecte (§ 5).
3. Un **didacticiel** en deux parcours, pour l'architecte et les chargé·es de tournoi, avec un bouton « Passer » (§ 6).
4. Une **page « Aide »** pour les chargé·es de tournoi, classée selon les onglets du tournoi (§ 7).

**Non-objectifs**
- Aide ou didacticiel pour le staff de terrain, le public ou les équipes (hors demande).
- Traduction, vidéo, assistant conversationnel.
- Génération des documents par le site à la demande (écartée, § 3).

**Anti-objectifs (échec même si « ça marche »)**
- Un secret, une clé, un mot de passe ou un identifiant d'accès dans un document téléchargeable.
- Un nom réel de joueur·se ou de jeune dans un document ou une capture.
- Des chiffres de participation ou l'événement d'avril 2027 dans la présentation (décision du porteur).
- Du jargon de code dans le document technique là où une phrase suffit ; du technique dans la présentation.
- Un didacticiel long, qui revient sans cesse ou qui bloque l'accès au site.
- Une aide qui contredit le comportement réel du site.

## 3. Approches

| Sujet | Options | Retenue |
|---|---|---|
| Production des documents | A. fichiers fabriqués à l'avance par un script du projet, déposés dans le site ; B. générés par le site à chaque téléchargement | **A, choix du porteur (2026-12-27)** : le contenu est rédigé, B n'apporte pas de fraîcheur et coûte du calcul sur l'hébergement (limite CPU des Workers) |
| Mémoire du didacticiel | A. par compte, en base ; B. par navigateur | **A, choix du porteur** : « première connexion » désigne une personne, pas un appareil |
| Arguments de la présentation | pistes du porteur + ajouts proposés | **pistes du porteur et ajouts, validés (2026-12-27)** |
| Aide | document ou page | **page dans le site** (choix laissé au rédacteur par le porteur) : toujours à jour avec le site, liens directs depuis chaque onglet |

## 4. Document technique (PDF)

**Lecteur** : partenaire technique, futur développeur, mais aussi toute personne qui cherche « comment ça marche ». Écrit en français clair ; le vocabulaire de code n'apparaît que lorsqu'il est indispensable (nom d'un service, d'un fichier à retrouver), toujours expliqué.

**Forme**
- Format A4 portrait, aux couleurs du site : noir #111111, blanc, jaune #FFD400, rouge #E4002B ; titres en Bebas Neue, texte en Inter.
- **Page de garde** aux couleurs (fond noir texturé du site, logo UFOSTREET, titre, date de version), **sommaire** paginé, **page de fin** (logos, « Fais vivre le ballon », contact **valentin.daux@ligue54.org**, date de version).
- **Logos UFOLEP et UFOLEP 54** sur la page de garde, la page de fin et en pied de chaque page (petit format).
- Visuel « juste un minimum » : bandeaux de titre de chapitre, encadrés « À retenir », quelques schémas simples (boîtes et flèches) et tableaux.
- Numéros de page ; date de version sur chaque page.

**Contenu (chapitres)**
1. L'outil en bref : à quoi il sert, pour qui, ce qui le rend unique.
2. Qui fait quoi : architecte, chargé·e de tournoi, staff (accès par lien, sans compte), public ; ce que chacun peut faire.
3. La vie d'un tournoi : de la création à l'archivage, étape par étape (onglets, statuts, jour J, clôture, saison).
4. Plan du site : chaque page, qui y accède, à quoi elle sert (public, espace chargé, administration, staff, écran géant).
5. Les règles du jeu dans l'outil : barème, rotations et planning, classement et égalités, phase finale, cartes coachs, imprévus, statistiques (TIPO, QPV, ZRR), défis, trophées et badges.
6. Les données et leur protection : quelles données, où elles sont stockées (Union européenne), qui les voit, durée de conservation et archivage, RGPD, mineur·es.
7. Comment le site est construit : hébergement (Cloudflare Workers), base de données et connexion (Supabase), e-mails, code source (GitHub), calculs faits dans le navigateur et pourquoi ; un schéma d'ensemble.
8. Faire évoluer et maintenir : où est le code, comment une modification arrive en ligne (vérifications automatiques, déploiement), migrations de la base, renvoi vers le guide de mise en ligne (`docs/deploiement.md`), liste des réglages nécessaires **par leur nom et leur rôle, jamais leur valeur**.
9. Les choix faits et pourquoi : par module, les décisions importantes du porteur et de conception (tirées des spécifications).
10. Liens : site en ligne, dépôt de code, documents de référence (livret, cahier des charges), services utilisés.
11. Glossaire : termes du tournoi (atelier, rupture, TIPO…) et termes techniques employés.

**Source et production**
- Rédigé à partir des spécifications du dossier `docs/superpowers/specs/` et du code réel ; en cas d'écart, le code fait foi.
- Le texte source est conservé dans le projet ; un script du projet produit le PDF (mise en page HTML imprimée en PDF par le navigateur Chromium). Le PDF produit est déposé dans le site.
- À régénérer à chaque module qui change le site (date de version mise à jour).

## 5. Présentation financeurs et partenaires (PowerPoint)

**Lecteur** : financeurs, partenaires institutionnels. **Aucune technique, aucun chiffre de participation, aucune mention de l'événement d'avril 2027.**

**Forme**
- Format 16:9, aux couleurs du site (mêmes couleurs et polices qu'au § 4) ; **logos UFOLEP et UFOLEP 54 sur chaque diapositive**, logo UFOSTREET en couverture et en fin.
- Peu de texte par diapositive (un titre, une phrase forte, au plus 3 éléments) ; **le discours complet dans les commentaires** de chaque diapositive.
- Captures d'écran du site sur données de démonstration (noms d'équipes fictifs, aucun nom de jeune) pour montrer plutôt que dire.

**Exactitude** **[Choix du rédacteur]** : chaque argument décrit ce que le site fait réellement. Remontée nationale et mutualisation : les données de tous les comités sont réunies dans un même outil et consolidées au niveau national en un instant (vue « National » de la saison) ; elles s'enrichissent à mesure que des comités rejoignent l'outil.

**Fil (10 à 12 diapositives)** — ordre et formulations laissés au rédacteur :
1. Couverture : UFOSTREET League, « Fais vivre le ballon ».
2. Le constat : un tournoi multisports unique, que personne ne sait outiller aujourd'hui.
3. La réponse : un outil entièrement dédié et adapté à notre tournoi multisports.
4. Les informations remontent au national en un instant, sans courir après.
5. Scores et statistiques mutualisés d'un tournoi à l'autre, d'un comité à l'autre.
6. L'inclusion mesurée sans questionner les jeunes (QPV, ZRR calculés à partir de l'adresse ; filles ; fidélité).
7. Des jeunes plus engagés : défis, trophées, badges de fidélité.
8. Le jour J simplifié : bénévoles opérationnels en une minute (lien ou QR code, sans compte), table de marque, écran géant.
9. Le public suit tout en direct sur téléphone : planning, classement, résultats.
10. Des données protégées : RGPD, archivage automatique, aucun nom affiché publiquement.
11. Déployable dans chaque département sans développement (un comité, ses couleurs, son dispositif).
12. Montrer notre force et notre organisation ; conclusion et contact : logos UFOLEP et UFOLEP 54 et l'adresse **valentin.daux@ligue54.org** (fournie par le porteur, 2026-12-27).

**Production** : script du projet (bibliothèque de génération PowerPoint), fichier déposé dans le site, régénéré comme le document technique.

## 6. Didacticiel

**Pour qui** : toute personne **ayant un rôle** (architecte, responsable de comité, chargé·e de tournoi). Une personne sans rôle (demande d'accès en attente ou refusée) ne voit ni didacticiel ni aide ; son parcours reste « non vu » jusqu'à l'obtention d'un rôle **[Choix du rédacteur]**.

**Deux parcours**
1. **« Découverte »** — à la première arrivée sur le tableau de bord (`/espace`). 5 à 6 étapes : le tableau de bord et la liste « À faire », la liste des tournois et les vues, « Créer un tournoi », la saison, l'aide.
1 bis. **« Administration »** (architecte seulement) — à la première arrivée dans l'administration (`/admin`, où l'architecte arrive après sa connexion). 3 à 4 étapes : le menu (demandes d'accès, utilisateurs, comités et dispositifs, catalogue), la page « Documents », le lien vers l'espace des tournois. Chaque parcours ne pointe que des éléments de sa page **[Choix du rédacteur : l'architecte arrive sur `/admin/demandes`, pas sur `/espace`]**.
2. **« Premier tournoi »** — à la première ouverture de l'espace d'un tournoi. 5 à 6 étapes : les onglets dans l'ordre de préparation (Infos → Catégories → Ateliers → Format → Inscriptions → Équipes → Planning → Plan du site → Staff), le statut du tournoi et la publication, le planning, l'accès du staff, le jour J (table de marque, écran géant), la clôture et les résultats.

**Comportement**
- Une bulle à la fois, qui pointe la zone concernée (le reste de l'écran assombri), avec « Précédent », « Suivant » (« Terminer » à la dernière), **« Passer »** toujours visible, et l'indication « 2 / 6 ».
- **Passer** ou **Terminer** marque le parcours comme vu pour ce compte ; il ne revient plus. La touche Échap vaut « Passer ».
- Les parcours sont **rejouables** depuis la page Aide (« Administration » : pour l'architecte seulement).
- Si une zone pointée est absente (écran étroit, élément masqué), la bulle s'affiche centrée sans pointer.
- Lisible à 320 px (bulle en bas de l'écran), au clavier (focus dans la bulle), sous « réduire les animations » (pas d'animation).
- Le didacticiel ne bloque jamais le site : une erreur d'enregistrement n'empêche pas de fermer la bulle.

**Mémoire** : par compte, en base (une ligne par compte et par parcours, avec la date). Chaque personne ne lit et n'écrit que ses propres lignes.

## 7. Page Aide

- Adresse dans l'espace chargé, accessible à toute personne qui y a accès (architecte compris) ; lien « Aide » dans l'espace chargé et dans l'administration.
- **Sections aux mêmes titres que les onglets du tournoi**, dans le même ordre et avec le même style (bande noire, titre Bebas Neue, bloc jaune pour la section active) : Infos, Catégories, Ateliers, Format, Inscriptions, Équipes, Planning, Plan du site, Staff, Statistiques, Résultats. Plus : « Avant de commencer » (accès, rôles), « Le jour J » (staff, table de marque, écran géant, chrono, imprévus), « Après le tournoi » (clôture, trophées, archivage, saison).
- Chaque section : un court « À savoir », les **points bloquants** mis en évidence (encadré rouge), puis les questions-réponses dépliables.
- Un **sommaire** cliquable en tête et un **champ de recherche** qui filtre les questions.
- Sur chaque onglet du tournoi, un lien discret « Aide » mène directement à la section de cet onglet.
- Boutons « Revoir la découverte » et « Revoir le premier tournoi » (§ 6).
- Contenu rédigé à partir des spécifications et du code (messages d'erreur réels, conditions de publication, verrous) ; le comportement réel fait foi.

## 8. Page « Documents » (administration)

- Nouvelle entrée « Documents » dans le menu de l'administration (architecte seulement).
- Deux cartes : « Document technique » (PDF) et « Présentation partenaires » (PowerPoint), chacune avec sa date de version, son public et un bouton « Télécharger ».
- Les fichiers sont déposés dans le site : leur adresse est publique même si le lien n'apparaît que dans l'administration. Acceptable car ils ne contiennent aucun secret et sont faits pour être transmis (point signalé au porteur, 2026-12-27). Le dépôt de code est lui-même public : le document technique peut citer son adresse et décrire les règles d'accès (par leur rôle, jamais par une valeur) sans rien révéler de plus que le code **[Choix du rédacteur]**.

## 9. Logos et charte

- Logos existants du site (`public/brand/`) : UFOLEP et UFOLEP 54 (couleur sur fond clair, blanc sur fond noir), UFOSTREET.
- Les deux logos UFOLEP et UFOLEP 54 figurent **sur tous les documents** (PDF, PowerPoint), comme sur toutes les pages du site.

## 10. Ce qui reste au constructeur

- Formulation exacte des textes, découpage des étapes du didacticiel dans les bornes données, liste des questions de l'aide.
- Choix de la bibliothèque PowerPoint et de la méthode d'impression PDF, dans le respect du § 3.
- Choix des écrans capturés pour la présentation, sur données de démonstration.
