# Les données et leur protection

Le public d'UFOSTREET est en grande partie **mineur**. Le site a donc été conçu pour collecter le moins de données possible, les garder dans l'Union européenne et ne les montrer qu'aux personnes qui en ont besoin. Ce chapitre dit quelles données existent, où elles sont, qui les voit et combien de temps elles restent.

## Quelles données sont collectées

| Données | D'où elles viennent | Pourquoi |
|---|---|---|
| Joueur·ses : nom, prénom, date de naissance, genre (facultatif, obligatoire en catégorie féminine), adresse postale | Formulaire d'inscription en ligne, import Excel, saisie à la main ou sur place | Contrôler l'âge et la catégorie, reconnaître une personne d'un tournoi à l'autre, situer l'adresse (QPV, commune rurale) |
| Joueur·ses : autorisation parentale, droit à l'image, affiliation (licence UFOLEP et son numéro, UFOPASS, TIPO ou aucune) | Mêmes formulaires (cases à cocher et listes) | Être en règle avec les familles et le cahier des charges |
| Équipe : nom, structure, référent·e adulte (nom, e-mail, téléphone facultatif) | Formulaire d'inscription | Contacter l'équipe, valider l'inscription |
| Inscrit·e seul·e : les mêmes données qu'un·e joueur·se, plus le contact d'un responsable légal pour un·e mineur·e | Formulaire « M'inscrire seul·e » | Placer la personne dans une équipe |
| Organisateur·rices : nom, prénom, e-mail, comité, fonction, message de demande | Page « Demande d'accès » | Attribuer un rôle |
| Staff de terrain : le prénom saisi à l'ouverture du lien | Page d'activation du lien staff | Tracer qui a saisi quoi |
| Résultats, chronomètre, corrections avec motif | Saisie du jour J | Classement, statistiques, traçabilité |

Ce qui n'est **pas** collecté : aucune photo de jeune, aucun document d'identité, aucun numéro TIPO (un numéro saisi est effacé), aucun scan d'autorisation parentale. Pour chaque mineur·e, la personne qui inscrit l'équipe **atteste** détenir l'autorisation écrite du responsable légal ; cette attestation est horodatée et ne peut plus être modifiée.

L'appartenance à un **quartier prioritaire (QPV)** ou à une **commune France Ruralités Revitalisation (ex-ZRR)** n'est jamais demandée : le site la déduit de l'adresse (voir chapitre 5). La **position du domicile** (les coordonnées de l'adresse choisie dans les suggestions) est **conservée** avec la fiche de chaque joueur·se et de chaque inscrit·e seul·e : elle sert à établir les TIPO et au calcul QPV / FRR. Pour proposer l'adresse pendant la saisie, le navigateur interroge le service public d'adresses de l'État (Géoplateforme) en lui envoyant **seulement le texte de l'adresse tapée**, jamais un nom.

## Où elles sont stockées

Toutes les données sont dans une seule base de données, chez le service **Supabase**, hébergée dans l'**Union européenne** (en Irlande) ; le guide de mise en ligne interdit toute région hors UE. Les fichiers déposés (affiches, logos de structure, plans du site, photos d'accueil du dispositif) sont dans l'espace de fichiers du même service.

Le site lui-même (chapitre 7) ne garde rien : il lit et écrit dans la base à chaque demande. Les fichiers produits pour l'utilisateur (PDF, Excel, carte d'équipe) sont fabriqués **dans son navigateur** et ne sont pas conservés en ligne.

Quelques précautions supplémentaires :

- l'adresse internet (IP) d'une personne qui s'inscrit n'est jamais enregistrée en clair : seule une empreinte brouillée sert à limiter le nombre d'envois, pour bloquer les robots ;
- le compteur de consultations des pages publiques ne compte que des totaux par jour, **sans cookie ni traceur** ;
- le lien d'un accès staff n'est conservé que **chiffré**, avec une clé qui n'est pas dans la base (réglage `STAFF_TOKEN_KEY`, chapitre 8) ;
- les pages d'équipe, d'atelier et du staff demandent aux moteurs de recherche de ne pas les référencer.

## Qui voit quoi

Les droits ne sont pas seulement appliqués par les pages : ils sont inscrits **dans la base elle-même**, sous forme de règles d'accès vérifiées pour chaque ligne de chaque table (on parle de « sécurité au niveau des lignes », en anglais *Row Level Security* ou RLS). Une page mal construite ne pourrait donc jamais montrer les données d'un autre comité.

| Qui | Ce qu'il ou elle peut lire |
|---|---|
| Architecte | Tout, y compris le journal des actions sensibles. |
| Chargé·e de tournoi | Les fiches complètes (joueur·ses, référent·es, inscrit·es seul·es) des tournois de **son comité**, leurs statistiques et la saison de son comité. |
| Responsable de comité (si activé) | Les demandes d'accès et la saison de son comité. |
| Staff de terrain | Le planning, les rencontres et les noms d'équipes de son tournoi ; **jamais** une fiche de joueur·se. |
| Public | Noms et numéros d'équipes, scores, classements, chiffres agrégés ; jamais un nom de jeune, une adresse, une date de naissance ou un contact. |
| Chaque personne connectée | Son propre profil et sa propre mémoire du didacticiel. |

Les chiffres publics de participation n'apparaissent qu'à partir de **10 joueur·ses** dans le tournoi, pour qu'un total ne permette pas de reconnaître quelqu'un ; QPV, communes rurales, affiliations et droit à l'image ne sont **jamais** publics. Les badges de fidélité s'affichent en public au niveau de l'équipe, sans aucun nom.

Les **exports nominatifs** (fichier Excel des participants, liste des jeunes des équipes qualifiées) ne sont proposés qu'à la personne qui gère le tournoi, et fabriqués dans son navigateur.

Un **journal des actions sensibles** garde la trace des attributions de rôles, des décisions sur les demandes d'accès, des changements de statut, des corrections de score, des dérogations et des accès staff ; il ne contient aucune donnée personnelle de jeune et seul·e l'architecte le lit.

## Combien de temps elles restent

- Un tournoi terminé est **archivé** par le·la chargé·e ou, au plus tard, automatiquement **30 jours après sa fin** (chapitre 3). Archivé, il passe en **lecture seule pour tout le monde** et les accès staff encore valides sont révoqués.
- Un tournoi qui n'a pas commencé peut être **supprimé** : ses équipes et leurs joueur·ses sont alors effacé·es avec lui. En revanche, refuser une équipe ou retirer un·e inscrit·e seul·e change seulement son statut : la fiche reste en base.
- **Aucune suppression automatique des données personnelles n'est prévue pour l'instant** : la durée de conservation reste à fixer avec l'UFOLEP. C'est une décision du porteur. Les fiches, position du domicile comprise, sont conservées ; elles servent notamment à mesurer la fidélité des jeunes d'un tournoi et d'une saison à l'autre.
- Sauvegardes : celles du service Supabase, plus les exports Excel que le·la chargé·e peut faire à tout moment.

## Mineur·es et droit à l'image

- **Autorisation parentale** : demandée pour chaque mineur·e, à toutes les inscriptions (en ligne, import, sur place), avec l'attestation horodatée décrite plus haut. Le contrôle de l'âge à l'inscription s'appuie sur l'année de naissance et la catégorie.
- **Droit à l'image** : une case par joueur·se. Le·la chargé·e peut la rendre obligatoire (onglet « Inscriptions », « Exigences à l'inscription »). L'onglet « Statistiques » indique combien de joueur·ses n'ont pas donné leur accord et combien d'équipes sont concernées, et l'export des participants le précise pour chacun·e : de quoi prévenir les personnes chargées des photos et des vidéos.
- **Aucun nom de jeune en public**, ni sur les pages, ni sur l'écran géant, ni sur la carte d'équipe à partager.
- Les captures d'écran des documents de présentation sont faites sur des **données de démonstration** aux noms fictifs.

> **À retenir** Les données des jeunes (identité, adresse, autorisations, affiliation) sont stockées dans l'Union européenne, lisibles seulement par la personne qui gère le tournoi et par l'architecte, selon des règles appliquées par la base elle-même. Le public ne voit que des équipes, des scores et des totaux. Les tournois s'archivent en lecture seule au plus tard 30 jours après leur fin ; les fiches sont conservées, sans suppression automatique pour l'instant (durée à fixer avec l'UFOLEP).
