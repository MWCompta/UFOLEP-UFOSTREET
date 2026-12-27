# Les règles du jeu dans l'outil

Ce chapitre décrit comment le site applique le règlement UFOSTREET : comment il compte les points, construit le planning, établit le classement, conduit la phase finale et produit statistiques, défis, trophées et badges. Les valeurs indiquées sont **les valeurs par défaut** : presque toutes sont modifiables par le·la chargé·e pour son tournoi.

## Les familles d'ateliers

Un tournoi UFOSTREET mêle cinq familles de défis, plus un défi parallèle :

| Famille | Exemples | Dans la rotation ? |
|---|---|---|
| Classique | Foot à 5, Basket 3c3, Panna | Oui |
| Sport-Citoyenneté | Santé, Égalité, Liberté, Prévention, Transition écologique | Oui |
| Cultures urbaines | Street Workout, danse urbaine, Double Dutch, Parkour, graff… | Oui |
| Freestyle imposé | Foot, Basket… | Oui |
| Rupture | 1 contre 1, Agilité, Talent UFO STREET… | Non : temps forts placés entre deux tours |
| 11 Story Insta | Défi de publication sur les réseaux sociaux | Non : défi parallèle, validé par la table |

Le catalogue officiel est géré par l'architecte ; un comité peut créer ses propres activités et les réutiliser. Le choix des ateliers est **libre** : la répartition conseillée par le livret pour le nombre d'équipes est affichée à titre indicatif, sans jamais bloquer.

## Le barème : comment un résultat devient des points

Chaque atelier a un barème, qui transforme le résultat saisi sur le terrain en **points de classement**. Il en existe cinq types :

| Type de barème | Ce que saisit l'animateur·rice | Points par défaut |
|---|---|---|
| Affrontement (duel) | Le score de chaque équipe | Victoire 4, nul 2, défaite 2 |
| Coopération | Réussi ou échoué, par équipe | Réussite 4, échec 2 |
| Gagnant·es | La ou les équipes gagnantes | Gagnant·e 3, autres 0 |
| Classement par places | L'ordre d'arrivée (ex æquo permis) | 1re 6, 2e 4, 3e 3, autres 2 |
| Contrat | Rempli ou non rempli | Rempli 6, non rempli 0 |

Ces valeurs sont celles du livret UFOSTREET. La défaite rapporte autant que le nul, par choix pédagogique : jouer rapporte des points. Une option « égalité comptée comme victoire » existe pour les duels et les gagnant·es. Les règles propres à chaque sport (buts doubles, fautes) ne sont pas dans l'outil : elles servent sur le terrain à fixer le score.

Ce qui compte comme une **victoire** (pour les cartes coachs, le départage et les défis) : en duel, le meilleur score ; en coopération, la réussite ; en contrat, le contrat rempli ; chez les gagnant·es, être coché·e ; en classement par places, la 1re place. Le nul n'existe qu'en duel.

## Les cas particuliers du jour J

- **Repos** : quand une équipe n'a pas de rencontre à un tour de rotation (nombre d'équipes impair, ateliers insuffisants), elle reçoit les points d'une victoire en duel (4), une fois le tour passé. Pas de points de repos pendant une rupture, ni pour un tour joué avant l'arrivée d'une équipe inscrite en retard.
- **Forfait sur une rencontre** : l'équipe forfait reçoit 0 point (réglable) ; en duel, l'adversaire reçoit la victoire avec un score de 3 à 0 (réglable), qui compte dans la différence de buts. Dans les autres barèmes, les équipes présentes sont jugées sur leur propre résultat.
- **Forfait pour la journée** : la table déclare l'équipe forfait ; toutes ses rencontres à venir sont marquées forfait d'un coup. Elle reste au classement avec ses points, sans plus recevoir de points de repos.
- **Défi 11 Story** : la table coche « contrat rempli » par équipe avant l'heure limite (fin du bloc 11 Story, ou fin de journée s'il se joue en parallèle) ; il rapporte des points, sans compter comme une rencontre jouée.
- **Bonus qualificatifs** : des points de bonus (par exemple 0, 2 ou 4, gagnés lors de rendez-vous précédents) peuvent être saisis par équipe ; ils s'ajoutent à son total.
- **Correction** : l'animateur·rice peut corriger son résultat jusqu'au début du tour suivant (pour le dernier tour du jour, ou une rupture, jusqu'à 15 minutes après la fin). Ensuite, seule la table de marque ou le·la chargé·e corrige, **avec un motif obligatoire** ; chaque correction est tracée (qui, quand, avant, après, motif). Deux saisies simultanées ne s'écrasent jamais : la seconde est refusée avec « Résultat modifié entre-temps ».

## Les cartes coachs

Si le tournoi les active (c'est le cas par défaut), chaque équipe dispose d'**une carte de chaque type pour toute la journée**. Une carte se joue au début d'une rencontre et n'est plus utilisable ensuite ; elle est notée à la saisie du résultat.

| Carte | Effet sur le terrain | Effet dans l'outil |
|---|---|---|
| CHEH −1 | Un·e joueur·se de l'équipe adverse est exclu·e de la rencontre. | Carte notée, sans effet de calcul. |
| Duel des coachs | Pierre-feuille-ciseaux entre coachs en 3 points gagnants ; le coach vainqueur fait commencer son équipe avec 1 point. | Le point de départ est compris dans le score saisi ; la carte est notée. |
| Double point | Les points de classement de la rencontre sont doublés. | Points doublés seulement en cas de victoire de l'équipe qui l'a jouée. |

## Le planning et les rotations

Le site construit la **rotation** de la phase préliminaire : à chaque tour, chaque atelier accueille une rencontre, et les équipes changent d'atelier au tour suivant. Le calcul se fait dans le navigateur du·de la chargé·e, en quelques secondes, en respectant dans cet ordre :

1. une équipe ne joue qu'une rencontre par tour, un atelier n'accueille qu'une rencontre par tour, deux équipes de catégories différentes ne se rencontrent jamais, sauf si ces catégories ont été regroupées (règles absolues) ;
2. chaque équipe passe au moins une fois sur chaque atelier, et les passages supplémentaires sont répartis équitablement ;
3. une équipe évite de rencontrer deux fois la même équipe adverse ;
4. les temps de repos sont équilibrés entre les équipes.

Un rapport de qualité s'affiche après chaque génération (adversaires rencontrés deux fois, passages par atelier, repos).

**Plusieurs jours** : cinq scénarios sont proposés — une seule journée ; rotation répartie sur 2 jours ; rotation le jour 1 et temps forts le jour 2 ; une catégorie par jour ; rotation complète chaque jour.

**Nombre impair d'équipes** : une équipe au repos à chaque tour, ou une rencontre à trois sur un atelier qui le permet (tous les barèmes sauf le duel).

**Le déroulé** intercale entre les tours des blocs : rupture, 11 Story, show, cérémonie, goûter, pause, phase finale. Une rupture a l'un de quatre formats : toutes les équipes ensemble ; duels deux par deux ; passages l'une après l'autre (ordre tiré au sort, heure de passage calculée) ; créneau libre (aucune rencontre préparée). Si une journée dépasse l'heure de fin souhaitée, l'outil le signale et propose de réduire la durée ou le nombre de tours.

**Rencontres entre catégories** : quand une catégorie a peu d'équipes, le·la chargé·e peut la **regrouper** avec une autre. Les équipes du groupe se rencontrent alors sans distinction, et le classement est commun, chaque équipe gardant le badge de sa catégorie. Le regroupement vaut pour la première phase seulement (phase finale par catégorie) ou jusqu'à la fin (un seul tableau final et un seul podium pour le groupe).

## Les imprévus

- **Chronomètre** : la table de marque lance chaque tour ; le chrono ne démarre **jamais seul**. Un tour comprend une phase « Jeu » (la durée de l'atelier le plus long), puis « Changement de station », signalé en grand sur l'écran géant. Pause, reprise et arrêt sont possibles.
- **Retard** : il se constate tout seul au lancement d'un tour (heure réelle moins heure prévue) ou se règle à la main (+5 min, −5 min, valeur libre). Tous les horaires suivants du jour sont décalés partout (pages, écran, délais de correction) sans republier le planning ni changer les documents imprimés.
- **Atelier fermé** : la table ferme un atelier avec un motif interne ; toutes ses rencontres, jouées comme à venir, sont **neutralisées** (elles ne comptent plus au classement). Rouvrir l'atelier les fait recompter.
- **Liste des équipes qui change** : « Recalculer la suite du planning » garde les tours commencés et refait les suivants avec les équipes confirmées ou présentes. Une équipe arrivée en retard joue les tours restants et part avec le handicap des tours manqués ; une équipe forfait sort des tours suivants.

## Le classement et les égalités

Le classement est établi **par catégorie** (ou par groupe de catégories), recalculé à chaque résultat. Le total d'une équipe additionne : ses points de rotation et de ruptures, ses points de repos, son 11 Story et ses bonus. Le classement montre le rang, le numéro et le nom de l'équipe, ses points, ses rencontres jouées, ses victoires, nuls et défaites, sa différence de buts.

En cas d'égalité de points, le·la chargé·e choisit l'ordre des **critères de départage** parmi : différence de buts ou de points, buts ou points marqués, nombre de victoires, confrontation directe, points des défis classiques, tirage au sort. Par défaut : différence, puis marqués, puis **tirage au sort**. Le tirage est fait et enregistré par la table de marque ; tant qu'il n'est pas fait, les équipes restent à égalité au même rang.

## La phase finale

À la création, le·la chargé·e choisit s'il y aura une phase finale, et laquelle. Elle se joue **par catégorie** (ou par groupe fusionné jusqu'à la fin).

| Format | Qui joue | Déroulement |
|---|---|---|
| Aucune | — | Le classement préliminaire est le classement final. |
| Finale seule | Les 2 premières | 1re contre 2e. |
| Demi-finales + finale (par défaut) | Les 4 premières | 1–4 et 2–3, puis finale ; petite finale en option. |
| Quarts + demi-finales + finale | Les 8 premières | Tableau croisé ; petite finale et matchs de classement 5 à 8 en option. |
| Tableau complet | Toutes | Élimination directe ; les meilleures têtes de série sont exemptées du premier tour si besoin. |
| Matchs de classement pour tous | Toutes | 1re contre 2e, 3e contre 4e… chaque rencontre fixe deux places. |
| Poule finale | Un nombre choisi | Chacune rencontre chacune ; points du barème « affrontement ». |

Le format « Personnalisé » figure dans la liste mais ne se conduit pas encore dans l'outil.

- **Qualification** : quand toutes les rencontres d'une catégorie sont saisies, la table la qualifie en un geste. Le classement préliminaire de cette catégorie est alors **verrouillé** ; les appariements suivent le classement (ou un tirage au sort si choisi).
- **Rencontres en périodes** : chaque rencontre compte 1 à 6 périodes, chacune avec son activité, sa durée et son mode de score (score qui s'additionne, ou 1 point au vainqueur de la période). Par défaut : demi-finales en 2 périodes de 6 min de Foot à 5 ; finale en 4 périodes — Panna (3 min, point au vainqueur), Match urbain surprise (3 min, point au vainqueur), Basket 3c3 (6 min), Foot à 5 (6 min). Le score cumulé s'affiche en direct.
- **Égalité** : mort subite ou tirs au but (par défaut), prolongation, ou meilleur classement préliminaire.
- **Classement final** : les places décidées par la phase finale d'abord, puis les autres équipes dans l'ordre du classement préliminaire.

## La qualification nationale

Pour un tournoi qualifiant, le cahier des charges autorise **une équipe qualifiée par tournoi et par catégorie** pour la finale nationale. Après la clôture, le site propose l'équipe classée première de chaque catégorie ; le·la chargé·e confirme, ou désigne une autre équipe de la catégorie avec un motif (désistement…). Si l'équipe compte des joueur·ses en TIPO, un avertissement rappelle qu'une licence ou un UFOPASS est nécessaire pour la finale nationale ; la confirmation reste possible. Un export donne la liste des jeunes des équipes qualifiées.

## Les statistiques

Les statistiques sont calculées **à partir de ce qui est déjà saisi**, sans rien demander de plus aux jeunes ni aux bénévoles.

- **Participation** (chargé·e et architecte) : équipes et joueur·ses inscrit·es, présent·es, forfaits ; taux de présence ; âges ; filles et garçons ; part d'équipes mixtes ; communes et structures ; droit à l'image.
- **Affiliation** : chaque joueur·se est licencié·e UFOLEP, UFOPASS, **TIPO** (titre fédéral valable pour une étape départementale, mais pas pour la finale nationale) ou sans affiliation. Le site affiche le repère « Licences + UFOPASS : N / 250 » du cahier des charges.
- **QPV et ZRR** : le site situe chaque joueur·se à partir de son adresse, sans lui poser la question : en **quartier prioritaire de la politique de la ville (QPV)**, par croisement avec les périmètres officiels, ou en **commune France Ruralités Revitalisation (FRR, ex-ZRR)**, d'après la liste officielle des communes. Une adresse saisie sans suggestion reste « inconnue ». Ces chiffres ne sont **jamais publics**.
- **Sport** : points, rangs, victoires, points par famille, évolution du rang tour après tour, meilleure attaque et défense, plus large victoire, ateliers les plus disputés, et un **radar par équipe** (un axe par famille d'ateliers, part des points obtenus sur le maximum possible).
- **Organisation** : durée prévue et réelle de chaque journée, retard, temps de pause (d'après le journal du chronomètre), corrections, staff.
- **Audience** : nombre de consultations des pages publiques par jour, sans cookie ni traceur.

La page publique des statistiques montre le sport et quelques chiffres agrégés de participation, seulement si le tournoi compte **au moins 10 joueur·ses** (pour qu'un total ne permette pas de reconnaître une personne) ; jamais de QPV, FRR ou affiliation.

## Les défis, les trophées et les badges

Ces éléments ajoutent du jeu **sans rien changer à la réalité du tournoi** : ni au barème, ni au classement, ni au planning, ni au travail du terrain. Tout est déduit des résultats déjà saisis. Les rencontres avec un forfait, les repos, le 11 Story, les bonus, la phase finale et les ateliers fermés ne comptent pas pour les défis.

**Défis d'équipe** — visibles dès avant le tournoi en silhouettes grises, ils se colorent quand ils sont réussis :

| Défi | Condition |
|---|---|
| Série | 3 victoires de suite |
| Invaincus | Aucune défaite, sur au moins 3 rencontres |
| Équilibristes | Au moins deux tiers de ses rencontres en match nul, sur au moins 3 rencontres |
| Meilleure attaque | Meilleure moyenne de buts sur un atelier, une fois l'atelier terminé pour le groupe |
| Remontada | Passer des 2 dernières places au premier tiers du groupe (groupes d'au moins 6 équipes) |
| Muraille | 3 rencontres sans encaisser de but |
| Rebond | 2 fois une victoire juste après une défaite |
| Finisseurs | Gagner les 3 dernières rencontres |
| Briseurs de codes | Gagner toutes ses ruptures (au moins 2) |
| Tir groupé | Marquer à chaque rencontre, sur au moins 3 rencontres à score |
| Démarrage canon | Gagner les 2 premières rencontres |

**Défis collectifs** — tout le tournoi les réussit ensemble :

| Défi | Condition |
|---|---|
| Personne sur le banc | Chaque équipe gagne au moins une rencontre. |
| Zéro forfait | Aucun forfait sur le tournoi. |
| Dans les temps | 15 minutes de retard au plus sur l'ensemble du tournoi. |
| Tous présents | La liste des équipes confirmées ou présentes est figée 24 heures avant le premier tour ; elle n'a pas changé depuis, et chacune de ces équipes est pointée présente au lancement du premier tour de chaque jour. Défi proposé seulement si le planning a été publié au moins 24 heures avant le premier tour. |
| Suspense | Dans un groupe d'au moins 3 équipes, l'écart entre la 1re et la 2e avant le dernier tour ne dépasse pas les points d'une victoire. |

Sur l'écran géant, une barre d'avancement montre la part des rencontres jouées, et une courte **animation** salue les réussites rares, jamais plus d'une toutes les 3 minutes et jamais pendant une annonce, le podium ou une alerte.

**Trophées** — à la clôture, les défis réussis sont enregistrés comme trophées, avec leur **rareté** : « 8 % des équipes du tournoi », ou, dès que 3 tournois du même comité et de la même saison sont clos, « 8 % des équipes de la saison ». Un tournoi archivé garde ses trophées.

**Badges de fidélité** — dès son deuxième UFOSTREET, un·e joueur·se reçoit un badge selon le nombre d'UFOSTREET déjà faits (paliers 1, 2, 3, 4, 5, 7 et 10 ou plus ; aucun badge pour une première participation), en reconnaissant une personne par son nom, son prénom et sa date de naissance d'un tournoi à l'autre. Le·la chargé·e voit ces badges à côté du nom de chaque joueur·se, ainsi qu'un badge « Autre département » pour un·e jeune déjà venu·e ailleurs. En public, chaque équipe affiche les badges de ses joueur·ses **sans aucun nom**, et jamais le badge « Autre département ».

**Carte d'équipe** — une image carrée à partager, téléchargeable depuis la page publique de l'équipe : nom et numéro, catégorie, rang, radar, trophées, badges et logos, sans aucun nom de joueur·se.

> **À retenir** Le barème transforme chaque résultat en points (par défaut V 4, N 2, D 2) ; le classement les additionne avec repos, 11 Story et bonus, et départage par des critères choisis, jusqu'au tirage au sort. Le planning est généré automatiquement et s'adapte aux imprévus sans être republié. Statistiques, défis, trophées et badges sont tous déduits de ce qui est déjà saisi, et aucun nom de jeune n'apparaît en public.
