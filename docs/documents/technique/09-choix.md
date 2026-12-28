# Les choix faits et pourquoi

Chaque module du site a été précédé d'une spécification où les options possibles ont été comparées. Ce chapitre résume, module par module, les décisions qui comptent : celles du **porteur du projet** (le comité UFOLEP 54, qui a commandé l'outil) et les choix de conception qui en découlent. Pour le détail, chaque spécification se trouve dans le dépôt, dossier `docs/superpowers/specs` (chapitre 10).

## Les choix de départ

| Décision | Pourquoi |
|---|---|
| Un outil « le plus complet tout de suite », pour tout le cycle d'un tournoi. | Le terrain a besoin de tout le jour J : un outil partiel obligerait à garder les tableurs. |
| Une façade « simplissime », une arrière-boutique rigoureuse. | Un·e organisateur·rice débutant·e doit monter son tournoi sans formation ; les règles, elles, doivent être complètes et sûres. |
| Next.js avec Supabase, plutôt qu'un serveur à administrer ou un service Google. | Seule option gratuite sans entretien de serveur, adaptée aux données en tableaux (classements, statistiques), et transportable un jour vers un hébergement propre à l'UFOLEP. |
| Hébergement chez Cloudflare. | Offre gratuite qui autorise l'usage par une association. |
| Pas de mode hors connexion. | Le réseau mobile est disponible sur les sites de tournoi. |
| Seuls les éléments du cahier des charges qui touchent au tournoi sont repris. | L'accompagnement national des comités (financements, dotations, partenariats) est hors du périmètre de l'outil. |
| Les tournois unisports et familles sont prévus par la structure, mais leur écran viendra plus tard. | Ne pas retarder UFOSTREET, sans fermer la porte. |

## Module 1 — Le socle (comptes, rôles, administration)

- **Rôles rattachés à un périmètre** (plateforme, comité, tournoi) dès le départ : on pourra activer le responsable de comité sans tout refaire. C'est ce qui permet aujourd'hui sa case dans les paramètres.
- **Accès chargé·e de tournoi sur demande validée** par l'architecte (formulaire, confirmation de l'e-mail, validation en un clic) ; plus tard, validation par le responsable de comité.
- **Staff sans compte** : un lien ou un QR code, un prénom, et c'est tout. Aucun bénévole n'a à créer de compte ni à retenir un mot de passe.
- **Règles d'accès dans la base elle-même**, en plus des pages : une erreur d'écran ne suffit jamais à lire les données d'un autre comité.
- **Couleurs imposées par le dispositif** : le·la chargé·e ne modifie pas la charte, il ou elle ajoute ses visuels (affiche, logo de sa structure).

## Module 2 — Créer un tournoi et inscrire les équipes

- **Choix libre des familles et des ateliers**, sans minimum ni maximum : la répartition du livret est seulement affichée à titre indicatif, jamais imposée.
- **Inscriptions en amont** par un formulaire public rempli par le·la référent·e adulte, et **inscriptions sur place** par le staff le jour J.
- **Données des joueur·ses** limitées au nécessaire (identité, adresse, autorisations), lisibles seulement par la personne qui gère le tournoi et l'architecte.
- **Duplication** d'un tournoi pour repartir d'un modèle.

## Module 2 bis — Les retours après le premier essai

Après un essai réel, le porteur a demandé : l'ambiance UFOSTREET dès la page d'accueil ; **le calcul automatique des QPV et des communes rurales** à partir de l'adresse, au lieu d'une question posée à l'inscription ; un **modèle Excel vierge** et son import contrôlé ligne par ligne ; un accès « **Staff complet** » ; des **liens staff réaffichables** (conservés chiffrés) ; l'**inscription seul·e**, avec des équipes proposées automatiquement à partir des inscrit·es seul·es d'une même catégorie ; un minimum de 5 joueur·ses par équipe proposé par défaut.

## Module 3 — Rotations, planning et documents

- **Le planning se calcule dans le navigateur**, par une recherche qui part d'une solution simple puis l'améliore par échanges successifs. Un calcul exact « de manuel » ne savait pas traiter les équipes impaires ni les catégories qui partagent les ateliers ; un solveur mathématique était trop lourd. Référence à battre : la rotation réelle de Lunéville 2026 (16 équipes, 8 ateliers, 12 tours, aucun adversaire rencontré deux fois).
- **Les PDF se fabriquent dans le navigateur**, en un clic, plutôt que par l'impression d'une page : un vrai fichier, tout de suite.
- **Chaque rupture a sa propre forme** (toutes ensemble, duels, passages, créneau libre), pré-réglée selon l'activité et modifiable.
- **Plusieurs jours** possibles, et des pages publiques avec QR code pour chaque équipe et chaque atelier.

## Module 4 — Le jour J

- **Saisie d'un score chiffré** en duel ; le site en déduit victoire, nul ou défaite.
- **Les points sont calculés une seule fois**, par le même code que le classement, au moment de l'enregistrement ; le classement est recalculé par chaque téléphone. Calculer en double dans la base aurait doublé les risques d'erreur.
- **Le public relit les résultats à intervalle régulier** (10 secondes par défaut, réglable), sans connexion permanente : l'offre gratuite limite le nombre de connexions temps réel. Seuls l'écran géant et la table reçoivent un signal instantané, qui ne contient aucune donnée.
- **La table de marque est maîtresse du chronomètre** : il ne démarre jamais seul.
- **Un retard décale les horaires à l'affichage**, sans republier le planning : les documents imprimés restent valables.
- **Un atelier fermé neutralise ses rencontres**, qui recomptent s'il rouvre.
- **Les cartes coachs** (une de chaque par équipe et par jour) : le point du Duel des coachs est compris dans le score saisi, le Double point ne double qu'une victoire.

## Module 5 — La phase finale

- **Optionnelle** : sans phase finale, le classement préliminaire est le classement final.
- **Qualification par la table**, en un geste ; le classement préliminaire de la catégorie est alors verrouillé, pour qu'une saisie tardive ne change pas le tableau en cours.
- **Rencontres en périodes**, chacune avec son activité ; le même chronomètre, toujours piloté par la table.
- Format « Personnalisé » **reporté**.

## Recalcul de la suite et rencontres entre catégories

- **Recalculer toute la suite du planning** quand la liste des équipes change, en gardant ce qui a commencé : le planning reste équilibré, au prix d'un programme modifié pour les autres équipes (à prévenir). Insérer seulement la nouvelle équipe dans les trous lui aurait donné un parcours déséquilibré. Une équipe arrivée en retard **garde son handicap**.
- **Regrouper des catégories** qui jouent ensemble, dans toutes les combinaisons, en gardant la catégorie de chaque équipe visible ; pour la première phase seulement ou jusqu'à la fin (un seul podium pour le groupe).

## Module 6 — Après le tournoi

- **Clôture** : un bouton « Terminer le tournoi » utilisable à tout moment, avec un avertissement qui liste ce qui manque, sans rien bloquer. Les résultats sont **recalculés à partir des scores** plutôt que photographiés : une correction se répercute partout et deux versions ne peuvent pas diverger.
- **Qualification nationale** : une équipe par catégorie, proposée par le site, confirmée par le·la chargé·e ; option « tournoi qualifiant » choisie dès la création, car certains tournois ne qualifient que pour une finale départementale.
- **Statistiques** « le plus complètes possible » : les comptes qui touchent aux personnes sont faits par la base (seulement des totaux), le reste dans le navigateur ; une version réduite est publique ; le titre **TIPO** est ajouté aux affiliations, avec un avertissement pour la finale nationale, sans blocage.
- **Archivage automatique 30 jours après la fin**, par une tâche planifiée dans la base, fiable même si personne ne se connecte ; suspendu tant qu'un tournoi qualifiant n'a pas confirmé sa qualification ; l'architecte peut archiver en lot.
- **Saison** : bilan cumulé national et par comité, fidélité des jeunes comprise, alerte sur les personnes en double possible, toujours tranchée par un humain.
- **Aucune suppression automatique des données personnelles prévue pour l'instant** : la durée de conservation est à fixer avec l'UFOLEP. La **position du domicile** est conservée, pour établir les TIPO et le calcul QPV / FRR.

## Module 7 — L'identité graphique

- **Logos UFOLEP et UFOLEP 54 partout**, sur toutes les pages et tous les documents, quoi qu'il arrive ; ils sont fixés dans le site, et non téléversés, pour ne jamais manquer.
- **Logo de la structure organisatrice** et **affiche du tournoi**, déposés par le·la chargé·e ; une affiche en PDF est acceptée et transformée en image dans le navigateur.
- **Palette conservée** (noir, blanc, jaune, rouge ; Bebas Neue et Inter) et style « urbain » sur tout le site ; documents PDF et Excel aux couleurs.
- **Nouveaux badges de fidélité** animés, aux paliers 1, 2, 3, 4, 5, 7 et 10.
- **Suppression d'un tournoi** en cas d'erreur, tant qu'il n'a pas commencé.

## Module 8 — Défis, trophées et badges publics

- **Ne rien changer à la réalité du tournoi** : ni barème, ni classement, ni planning, ni travail supplémentaire pour le terrain ; tout est déduit de ce qui est déjà saisi.
- **Calcul mixte**, retenu par le porteur : défis calculés à l'affichage pendant le tournoi, liste des équipes figée 24 heures avant pour « Tous présents », trophées enregistrés à la clôture. Tout recalculer à chaque lecture rendait certains défis impossibles ; tout enregistrer à chaque score était fragile.
- **Le figement ne bloque rien** : les inscriptions restent modifiables jusqu'au dernier moment ; un changement fait seulement rater le défi.
- **Badges visibles en public au niveau de l'équipe, sans aucun nom**, et jamais le badge « Autre département ».
- **Écartés par le porteur** : badges de joueur·se hérités de l'équipe, classement des structures, vote du public, défis « Fair-play » et quelques autres. Reportés : radar individuel et pronostics.

## Module 9 — Documents, didacticiel et aide

- **Documents fabriqués à l'avance** par un script du projet et déposés dans le site, plutôt que générés à chaque téléchargement : le contenu est rédigé, le générer à la demande n'apporterait rien et coûterait du calcul sur l'hébergement (limite des 10 millisecondes).
- **Mémoire du didacticiel par compte**, en base, et non par navigateur : la « première connexion » désigne une personne, pas un appareil. Trois parcours (découverte, administration pour l'architecte, premier tournoi), toujours passables d'un clic.
- **L'aide est une page du site**, et non un document : elle reste à jour avec le site et chaque onglet du tournoi y mène directement.
- **Aucun chiffre de participation et aucune technique dans la présentation** pour les partenaires : le site est présenté comme un outil durable, pas à travers un événement particulier.

> **À retenir** Trois idées reviennent dans tous les choix : rester gratuit (les calculs lourds dans le navigateur, le minimum sur le serveur), protéger les jeunes (aucun nom en public, des règles d'accès appliquées par la base) et ne jamais alourdir le terrain (tout est déduit de ce qui est déjà saisi, rien n'est bloqué sans raison). Les décisions du porteur priment ; le détail de chacune est dans les spécifications du dépôt.
