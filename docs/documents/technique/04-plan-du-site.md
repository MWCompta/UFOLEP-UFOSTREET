# Plan du site

Ce chapitre liste **toutes les pages du site**, regroupées par espace. Pour chacune : son adresse (ce qui suit le nom du site dans la barre du navigateur), qui peut l'ouvrir et à quoi elle sert.

Dans les adresses, deux mots sont à remplacer :

- **nom-du-tournoi** : le nom court du tournoi, fabriqué à sa création à partir de son nom, de sa date de début et de quelques caractères tirés au hasard (par exemple « tournoi-de-nancy-2027-05-15-ab12 ») ; c'est l'adresse publique que l'on partage et que portent les QR codes ;
- **[n°]** ou **[fiche]** : le numéro d'une équipe, ou l'identifiant interne d'un atelier, d'une équipe, d'un tournoi ou d'un dispositif, ajouté automatiquement par le site quand on clique.

Si une personne ouvre une page à laquelle elle n'a pas droit, elle est renvoyée vers la connexion ou vers son espace, ou voit « page introuvable » : le site ne révèle jamais l'existence d'un tournoi qu'elle ne gère pas.

## Pages publiques, sans compte

Les pages d'un tournoi commencent par `/t/nom-du-tournoi`, abrégé ci-dessous en « … ».

| Adresse | Qui | À quoi elle sert |
|---|---|---|
| `/` | Tout le monde | Accueil : présentation du dispositif, tournois à venir (inscriptions ouvertes, closes ou en cours), « Comment ça marche », accès à l'espace organisateur. |
| `/t/nom-du-tournoi` | Tout le monde (tournoi non brouillon) | Page du tournoi : affiche, dates, lieu, description, bouton d'inscription, rubriques ; bloc « En direct », défis collectifs et barre d'avancement pendant le tournoi ; après la clôture, page de résultats permanente (podiums, classement final, scores, qualifiées). |
| `…/inscription` | Tout le monde, quand les inscriptions en ligne sont ouvertes | Formulaire : inscrire une équipe complète ou s'inscrire seul·e. |
| `…/planning` | Tout le monde, planning publié | Grille de tous les tours et ateliers, horaires, pauses, filtre par catégorie, retard éventuel. |
| `…/equipe/[n°]` | Tout le monde, planning publié | Feuille de route d'une équipe : prochaine station mise en avant, parcours tour par tour, adversaires, plan, derniers résultats, carte de défis, trophées et badges, carte d'équipe à télécharger. |
| `…/atelier/[fiche]` | Tout le monde, planning publié | Programme d'un atelier : rencontres tour par tour, résultats, plan ; « Atelier fermé » le cas échéant. |
| `…/classement` | Tout le monde, planning publié | Classement en direct par catégorie ou par groupe, puis classement final. |
| `…/finale` | Tout le monde, dès qu'une catégorie est qualifiée | Tableau de la phase finale, score de chaque période, rencontre en cours. |
| `…/statistiques` | Tout le monde (tournoi non brouillon) | Statistiques sportives, radar par équipe, évolution du rang, chiffres de participation agrégés (à partir de 10 joueur·ses). |
| `…/ecran` | Tout le monde ; affichée sur un grand écran | Écran géant 16:9 : chronomètre, classements, derniers résultats, prochain évènement, défis, annonces et podium pilotés par la table de marque. |

## Connexion et demande d'accès

| Adresse | Qui | À quoi elle sert |
|---|---|---|
| `/connexion` | Organisateur·rices (architecte, chargé·es, responsables de comité) | Se connecter par e-mail et mot de passe, ou recevoir un lien de connexion par e-mail. |
| `/demande-acces` | Toute personne du réseau UFOLEP | Créer son compte, puis demander le rôle de chargé·e de tournoi pour un comité ; suivre l'état de sa demande. |

## Espace des organisateur·rices (« Mon espace »)

| Adresse | Qui | À quoi elle sert |
|---|---|---|
| `/espace` | Toute personne connectée | Tableau de bord : « Bonjour », chiffres clés de la saison, « À faire maintenant », mes tournois, votre saison ; pour une personne sans rôle, l'état de sa demande ; pour l'architecte, ses entrées vers l'administration. Lance le didacticiel « Découverte » à la première visite. |
| `/espace/tournois` | Chargé·es de tournoi, architecte | Liste de mes tournois en cartes (affiche, date, statut, préparation, prochaine étape), avec « Ouvrir », « Page publique » et « Dupliquer ». |
| `/espace/tournois/nouveau` | Chargé·es de tournoi, architecte | Créer un tournoi (quatre blocs et aperçu en direct). |
| `/espace/saison` | Architecte (national ou un comité), chargé·es et responsables de comité (leurs comités) | Tableau de bord de saison : totaux, fidélisation, comparaison des tournois, communes, personnes en double possible, export Excel. |
| `/espace/aide` | Toute personne ayant un rôle | Aide classée selon les onglets du tournoi, avec recherche, points bloquants et boutons pour revoir le didacticiel. |

## Espace d'un tournoi (onglets)

Toutes ces pages sont réservées à **la personne qui gère le tournoi** : chargé·e de tournoi de son comité, ou architecte. Elles commencent par `/espace/tournois/[fiche]/`, abrégé ci-dessous en « … ». Le haut de page rappelle l'affiche, le statut, le nom du tournoi et propose « Page publique » et « Table de marque » ; chaque onglet a un lien « Aide » vers sa section de l'aide. À la première ouverture d'un tournoi, le didacticiel « Premier tournoi » se lance.

| Adresse | Onglet | À quoi elle sert |
|---|---|---|
| `…/infos` | Infos | Informations du tournoi, statut, visuels (logo, affiche), finale nationale, suppression. |
| `…/categories` | Catégories | Catégories du tournoi et rencontres entre catégories (groupes). |
| `…/ateliers` | Ateliers | Ateliers, activités, terrains, éducateur·rices, durées et barèmes. |
| `…/format` | Format | Ruptures, 11 Story, cartes coachs, forfaits, qui saisit, départage, phase finale et ses gabarits. |
| `…/inscriptions` | Inscriptions | Inscriptions en attente et réglages du formulaire. |
| `…/equipes` | Équipes | Liste des équipes, filtres, compteurs de quartiers prioritaires, accès aux pages suivantes. |
| `…/equipes/nouvelle` | Équipes | Ajouter une équipe à la main. |
| `…/equipes/import` | Équipes | Télécharger le modèle Excel vierge ou la fiche d'inscription papier ; importer un fichier rempli, avec compte rendu ligne par ligne avant enregistrement. |
| `…/equipes/libres` | Équipes | Inscrit·es seul·es : proposition automatique d'équipes, ajustement, validation. |
| `…/equipes/[fiche]` | Équipes | Fiche d'une équipe : coordonnées, joueur·ses et leurs badges de fidélité, statut, dérogations, points de bonus, défis. |
| `…/planning` | Planning | Assistant, génération, ajustement, publication, documents PDF, recalcul de la suite, « Démarrer le tournoi ». |
| `…/planning/qr` | Planning | Planche de QR codes de toutes les équipes et de tous les ateliers, à imprimer. |
| `…/plan` | Plan du site | Image du lieu et repères des ateliers. |
| `…/staff` | Staff | Créer, réafficher et révoquer les liens d'accès du staff. |
| `…/statistiques` | Statistiques | Participation, sport, organisation, audience ; bilan en PDF. Visible dès que le tournoi n'est plus en brouillon. |
| `…/resultats` | Résultats | Après la clôture : exports, qualification nationale, correction après clôture, trophées, archivage. |

## Pages du staff de terrain

| Adresse | Qui | À quoi elle sert |
|---|---|---|
| `/staff/acces` | Personne qui ouvre un lien staff | Saisir son prénom pour activer l'accès (une personne connectée doit d'abord se déconnecter). |
| `/staff` | Staff | Mes accès, planning publié en lecture, accueil (pointage des présences, forfaits, inscriptions sur place) selon le rôle, liens vers la saisie et la table. |
| `/staff/saisie` | Staff « saisie des scores », « table de marque » ou « complet » | Saisie des résultats : la rencontre du tour en cours en tête, les tours précédents accessibles. |
| `/staff/table` | Staff « table de marque » ou « complet », chargé·e, architecte | Table de marque : toutes les rencontres, corrections avec motif, chronomètre, retard, ateliers fermés, 11 Story, tirages au sort, écran géant, phase finale. |

## Administration (architecte seulement)

| Adresse | Rubrique | À quoi elle sert |
|---|---|---|
| `/admin/demandes` | Demandes | Demandes d'accès en attente, à accepter ou refuser ; page d'arrivée de l'architecte après sa connexion. |
| `/admin/utilisateurs` | Utilisateurs | Rechercher une personne, lui attribuer ou retirer un rôle (chargé·e de tournoi d'un comité, architecte). |
| `/admin/comites` | Comités | Liste des comités ; création et modification (code, nom, département). |
| `/admin/dispositifs` | Dispositifs | Liste des dispositifs (UFOSTREET d'abord). |
| `/admin/dispositifs/[fiche]` | Dispositifs | Thème d'un dispositif (couleurs, logo) et photos de la page d'accueil. |
| `/admin/catalogue` | Catalogue | Catalogue officiel des activités, par famille : création et modification, barème et durée par défaut. |
| `/admin/archivage` | Archivage suspendu | Tournois terminés depuis plus de 30 jours dont l'archivage attend la qualification nationale ; filtres et « Archiver tous ces tournois ». |
| `/admin/parametres` | Paramètres | Réglages généraux : fréquence de rafraîchissement des pages publiques (valeur enregistrée, pas encore lue par les pages, qui se rafraîchissent toutes les 10 secondes), activation des responsables de comité. |
| `/admin/documents` | Documents | Télécharger ce document technique et la présentation pour les partenaires, avec leur date de version. |

Le menu de l'administration donne aussi accès à l'aide ; le titre « Administration » ramène à l'espace des tournois. À la première visite de l'administration, le didacticiel « Administration » se lance.

## Adresses sans page

Quelques adresses ne montrent pas de page mais rendent un service : les liens de confirmation d'adresse e-mail et de connexion reçus par e-mail (`/auth/…`), qui connectent la personne puis la renvoient vers la bonne page ; et le téléchargement du QR code de la page publique d'un tournoi (`/espace/tournois/[fiche]/qr`), réservé à la personne qui gère le tournoi.

> **À retenir** Le site a cinq espaces : le public (pages `/t/…`, sans compte), l'espace des organisateur·rices (`/espace`), les onglets d'un tournoi (réservés à qui le gère), le staff (`/staff`, par lien) et l'administration (`/admin`, architecte seulement). Les pages publiques d'un tournoi n'existent qu'une fois le tournoi sorti du brouillon ; la plupart attendent en plus la publication du planning.
