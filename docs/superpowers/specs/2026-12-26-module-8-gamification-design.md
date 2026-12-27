# Module 8 — Gamification (défis, trophées, badges publics, écran géant)

- Statut : validé par le porteur (2026-12-26)
- Spécification mère : `2026-11-30-plateforme-tournois-ufostreet-design.md` (§ 18)
- S'appuie sur : badges de fidélité (module 6c), classement (module 4a), écran géant (module 4b), clôture (module 6a), statistiques et radar d'équipe (module 6b), identité graphique (module 7)

## 1. Intention

Ajouter du visuel, de la compétition et de la reconnaissance **sans rien changer à la réalité du tournoi** : ni au barème, ni au classement, ni au planning, ni au travail des responsables de terrain. Comme les badges de fidélité, tout est calculé à partir de données déjà saisies (résultats, statuts d'équipes, retards du jour).

Trois rôles distincts, pour éviter les doublons :

| Élément | Ce qu'il dit | Quand il se voit |
|---|---|---|
| **Badges** (existants) | qui vient : l'histoire des joueur·ses | avant et pendant le tournoi, puis rassemblés en petit groupe |
| **Défis** | ce que l'équipe (ou tout le tournoi) peut réussir | pendant le tournoi : carte de défis, silhouettes grises qui se colorent |
| **Trophées** | les défis réussis, conservés | après la clôture, devant les badges, avec leur rareté |

## 2. Objectifs, non-objectifs, anti-objectifs

**Objectifs**
- Badges de fidélité visibles en public au niveau de l'équipe, sans nom (§ 4).
- Défis d'équipe et défis collectifs calculés automatiquement (§ 5, § 6), carte de défis visible dès le départ (§ 7).
- Trophées enregistrés à la clôture, avec leur rareté (§ 8).
- Carte d'équipe « jeu vidéo » téléchargeable (§ 9).
- Écran géant : barre d'avancement, vue des défis collectifs, animations rares et soignées (§ 10).

**Non-objectifs (axes d'amélioration notés, pas faits maintenant)**
- Radar individuel / fiche de joueur·se : il faudrait que chaque responsable de terrain identifie les joueur·ses ; le terrain n'y est pas prêt.
- Pronostics du public (podium de chaque groupe avant le tournoi).

**Écartés par le porteur** : badges de joueur·se hérités de l'équipe, classement des structures, compteur de buts collectif, défis Polyvalents / Spécialistes / Fair-play, Coup de cœur, affiche palmarès, vote du public, limite d'animations par heure.

**Anti-objectifs (ce qui ferait échouer le module même s'il « marche »)**
- Un nom de joueur·se affiché en public (mineur·es : droit à l'image, RGPD).
- Le badge « Autre département » visible en public.
- Une saisie supplémentaire demandée sur le terrain.
- Un défi plus accessible à certaines équipes qu'à d'autres du fait du planning.
- Un écran géant saturé d'animations ou d'icônes ; des listes surchargées.

## 3. Approches envisagées

| Approche | Principe | Écartée / retenue |
|---|---|---|
| A. Tout calculé à l'affichage | défis recalculés depuis les scores à chaque lecture | écartée : « Tous présents » impossible sans figement, rareté de saison coûteuse, trophées d'archives instables si une règle change |
| B. Enregistrement à chaque réussite | la base écrit le défi dès la saisie du score | écartée : logique lourde en base, à défaire à chaque correction, fragile |
| **C. Mixte** | calcul à l'affichage pendant le tournoi ; figement des équipes 24 h avant ; trophées enregistrés à la clôture | **retenue par le porteur** (2026-12-26) |

## 3 bis. Règles communes de calcul

- **Rencontres comptées** : phases `rotation` et `rupture` (`ResultRow.phase`). Ne comptent pas : repos, 11 Story, bonus qualificatifs, phase finale, ateliers fermés (`closedWorkshopIds`).
- **Rencontres avec forfait** : une rencontre où au moins une équipe est forfait est ignorée par tous les défis (une victoire par forfait adverse n'est pas méritée).
- **Issue** : celle que le site calcule déjà et affiche en V/N/D au classement (`TeamPoints.outcome`, `computeMatchPoints`) : duel → victoire / nul / défaite (pas de nul si « égalité comptée comme victoire ») ; coopération et contrat → réussite = victoire, échec = défaite ; gagnant·e·s → gagnant = victoire, autres = sans issue ; classement par places → 1re place = victoire, autres = sans issue. **[Décidé par le porteur, 2026-12-26]** Les rencontres sans issue (`none`) sont **sautées** : elles n'interrompent ni ne prolongent une série. Conséquence : seules les rencontres en duel peuvent donner un nul (Équilibristes).
- **Buts** : « buts marqués / encaissés » = `goalsFor` / `goalsAgainst` ; une rencontre où ils sont `null` (pas de score) est ignorée par les défis qui portent sur les buts.
- **Ordre des rencontres d'une équipe** : ordre du planning publié (tour, puis pause de rupture), pas l'ordre de saisie.
- **Référence de classement** : le **groupe de rencontre** (`groupId`), même quand il réunit deux catégories.
- **Équipes retenues** : celles que le classement retient (`teamStatus` : `confirmed`, `present`, `forfeit`) ; une équipe forfait ne gagne aucun défi.
- **Corrections de score** : pendant le tournoi, tout est recalculé ; une correction peut faire apparaître ou disparaître un défi. Après la clôture, une correction (correction après clôture, module 6a) recalcule et réenregistre les trophées du tournoi (§ 8).
- **Calcul** : fonctions pures du domaine (`src/domain/gamification/`), testées comme le classement, utilisées à l'identique par les pages publiques, l'espace du chargé, l'écran géant (dans le navigateur, comme le classement) et l'enregistrement à la clôture.

## 4. Badges de fidélité en public, au niveau de l'équipe

- Chaque équipe affiche **les badges de tous ses joueur·ses**, fidèlement : 8 joueur·ses badgé·es = 8 badges, **sans aucun nom ni prénom**.
- Badge « Autre département » : **jamais** en public (inchangé dans l'espace du chargé).
- Tailles : environ 18 px dans les listes (classements, cartes de l'accueil, écran géant), taille normale sur la page publique de l'équipe. Au-delà de la largeur disponible, les badges se chevauchent légèrement (pile) plutôt que de passer à la ligne ; l'ordre est du palier le plus haut au plus bas.
- Version fixe sous `prefers-reduced-motion` et à l'impression (règle du module 7) ; dans les listes, version fixe toujours (pas d'animation en petite taille).
- Données : une lecture publique renvoie, par équipe, la liste des paliers (`[10, 5, 3, 1, …]`), rien d'autre. Même calcul que les badges de l'espace du chargé (doublons fusionnés, module 6c).
- Où : page publique de l'équipe, classement public, écran géant (classement paginé). Partout ailleurs où une équipe est citée en public (derniers résultats, prochaines rencontres, tableau de phase finale), ajouter les badges seulement si la place le permet sans surcharge.

## 5. Défis d'équipe

Un défi d'équipe est **acquis** dès que sa condition est remplie (même s'il est annoncé plus tard) ; il est **raté** quand il ne peut plus être rempli. Les défis évalués « à la fin » ne sont connus que quand l'équipe a joué toutes ses rencontres comptées.

| Code | Nom | Condition | Évalué |
|---|---|---|---|
| `serie` | Série | 3 victoires de suite (rencontres d'issue `none` sautées) | dès la 3e victoire |
| `invaincus` | Invaincus | aucune défaite, au moins 3 rencontres avec issue | à la fin |
| `equilibristes` | Équilibristes | au moins 2/3 des rencontres avec issue en égalité, au moins 3 rencontres avec issue | à la fin |
| `meilleure_attaque` | Meilleure attaque de l'atelier | voir § 5.1 | quand l'atelier est terminé pour le groupe |
| `remontada` | Remontada | voir § 5.2 | dès qu'elle est remplie ; ne se perd plus |
| `muraille` | Muraille | aucun but encaissé sur 3 rencontres (pas forcément de suite) | dès la 3e |
| `rebond` | Rebond | 2 fois dans le tournoi : une victoire juste après une défaite | dès la 2e fois |
| `finisseurs` | Finisseurs | les 3 dernières rencontres avec issue sont des victoires | à la fin |
| `briseurs` | Briseurs de codes | toutes ses rencontres de la phase `rupture` gagnées, au moins 2 | à la fin |
| `tir_groupe` | Tir groupé | score > 0 à chaque rencontre qui a un score, au moins 3 telles rencontres | à la fin |
| `demarrage` | Démarrage canon | les 2 premières rencontres avec issue sont des victoires | dès la 2e |

### 5.1 Meilleure attaque de l'atelier
- Pour chaque **atelier** et chaque **groupe** : moyenne de `goalsFor` de chaque équipe sur ses rencontres de cet atelier qui ont un score (moyenne si 2 rencontres ou plus).
- La meilleure moyenne gagne ; égalité → défi partagé. Moyenne nulle (0) → personne.
- Attribué quand toutes les rencontres prévues de cet atelier pour ce groupe ont un résultat (sinon le leader changerait sans cesse).
- Une équipe peut le gagner sur plusieurs ateliers : un trophée par atelier (libellé « Meilleure attaque · Foot à 5 »).
- Atelier sans score (coopération, contrat, places) : pas de défi.

### 5.2 Remontada
- Seulement dans un **groupe d'au moins 6 équipes** retenues non forfait ; ailleurs, le défi n'est pas proposé (absent de la carte) **[Choix du rédacteur]**.
- Après chaque tour, classement du groupe calculé avec les seuls résultats des rencontres jusqu'à ce tour (les pauses de rupture comptent avec le tour qu'elles suivent), points de repos des tours ≤ ce tour inclus, mêmes critères de départage. Les équipes forfait sont retirées de ce classement **[Choix du rédacteur]**.
- Acquise si l'équipe a été, à la fin d'un tour (après au moins une rencontre jouée par elle), dans les **2 dernières places**, puis, à la fin d'un tour ultérieur, dans le **premier tiers** (rang ≤ `ceil(n / 3)`, n = équipes retenues non forfait du groupe).
- Une fois acquise, elle ne se perd plus, même si l'équipe redescend.

## 6. Défis collectifs du tournoi

| Code | Nom | Condition | Évalué |
|---|---|---|---|
| `personne_banc` | Personne sur le banc | chaque équipe retenue non forfait a au moins une victoire | réussi dès la dernière équipe ; raté à la fin des rencontres comptées |
| `zero_forfait` | Zéro forfait | aucune équipe forfait et aucune rencontre avec forfait | révélé à la fin des rencontres comptées |
| `dans_les_temps` | Dans les temps | retard cumulé ≤ 15 min : somme, sur tous les jours, du retard du jour relevé au lancement du dernier tour du jour (`round_launch_delays`, § 11), chaque jour compté au moins 0 (une avance ne compense pas un retard) **[Choix du rédacteur]** | au lancement du dernier tour du dernier jour |
| `tous_presents` | Tous présents | voir § 6.1 | au lancement |
| `suspense` | Suspense | dans au moins un groupe d'au moins 3 équipes, avant son dernier tour, l'écart de points entre 1er et 2e est ≤ aux points d'une victoire (`versus.win` du barème par défaut) | après le dernier tour du groupe |

**Dans les temps, précisions** : sans relevé (tour lancé avant sa mise en place, lecture en erreur), le retard du jour de `day_delays` applicable à l'horaire prévu le remplace. Tant que le dernier tour d'un jour, même antérieur, n'a pas été lancé, le défi reste en attente ; à la clôture, il est alors « non proposé » (retard jamais mesuré).

### 6.1 Tous présents
- **24 h avant le début** (heure de début du premier tour du planning publié), la liste des équipes retenues est figée automatiquement (tâche planifiée horaire).
- **Contrôle, par jour** **[Choix du rédacteur]** : au lancement du premier tour de chaque jour (premier `live_launch` du jour), toutes les équipes figées qui jouent ce jour-là (catégories du jour, `days[].categoryIds`) doivent être pointées « présente ». Le pointage peut avoir été fait avant ou après le passage en « En cours » : seul compte l'état au lancement du premier tour.
- Réussi si le contrôle passe chaque jour **et** qu'aucune équipe n'a été ajoutée, retirée ou remplacée depuis le figement (liste des équipes retenues identique, forfait compris comme retrait). Raté dès qu'un contrôle échoue ou qu'un changement survient.
- Pas de figement (planning publié moins de 24 h avant) → défi non proposé pour ce tournoi.
- Le figement ne sert qu'à juger le défi : la liste des inscrit·es reste modifiable jusqu'au dernier moment, sans blocage ni avertissement ; une modification fait seulement rater le défi **[Décidé par le porteur, 2026-12-26]**.

### 6.2 Barre d'avancement (pas un défi)
- Pourcentage des rencontres comptées qui ont un résultat, sur le total prévu. Toujours croissante sauf correction. Affichée sur l'écran géant et sur la page publique du tournoi.

## 7. Carte de défis (pendant le tournoi)

- **Page publique de l'équipe** et **fiche équipe du chargé** : grille de tous les défis d'équipe, en silhouette grise avec leur règle courte ; un défi acquis prend sa couleur (écusson, forme distincte du cercle des badges), un défi raté s'estompe davantage. Meilleure attaque : une ligne par atelier de l'équipe. Sur la page publique de l'équipe, la carte se place sous la prochaine station (l'information du jour d'abord, sur téléphone).
- **Page publique du tournoi** : défis collectifs avec leur état (à venir, en cours, réussi, raté) et barre d'avancement.
- **Avant le tournoi** : tout en silhouette, pour que les équipes sachent ce qu'elles peuvent viser.
- Dans les listes (classement), pendant le tournoi : les badges (§ 4) et, à droite, le nombre de défis acquis en petit écusson chiffré (« ⬢ 3 ») — pas la liste complète.

## 8. Trophées (après la clôture) et rareté

- À la clôture (module 6a, `finishTournament`), le serveur recalcule les défis à partir de la base et **enregistre les trophées** : par équipe, chaque défi d'équipe acquis (avec l'atelier pour Meilleure attaque) ; pour le tournoi, l'état final de chaque défi collectif. L'écriture passe par le serveur (client service), pas par une fonction appelable par un chargé, pour qu'aucun trophée ne puisse être fabriqué.
- Une correction après clôture recalcule et remplace les trophées du tournoi.
- Le tournoi archivé garde ses trophées tels qu'enregistrés, même si une règle change plus tard.
- **Rareté** : sous chaque trophée, part des équipes qui l'ont obtenu — « 8 % des équipes du tournoi » ; dès qu'au moins 3 tournois **du même comité et de la même saison** sont clos, « 8 % des équipes de la saison » à la place **[Choix du rédacteur : périmètre comité, comme les pages publiques d'un comité]**. Calculée à partir des trophées enregistrés. Meilleure attaque : rareté du défi dans son ensemble (une équipe compte une fois, quel que soit le nombre d'ateliers).
- **Écriture et échec** **[Décision du porteur, 2026-12-27]** : l'action de clôture calcule les trophées, les écrit avec le client service, puis passe le tournoi en « Terminé ». Si l'écriture échoue, la clôture a lieu quand même : l'onglet Résultats l'annonce (« Tournoi terminé, mais les trophées n'ont pas pu être enregistrés… ») et le bouton « Recalculer les trophées » relance l'écriture ; d'ici là, les pages publiques montrent le tournoi clos sans trophée. Même règle pour la correction après clôture (le résultat corrigé reste enregistré ; le même bouton relance l'écriture).
- **Affichage après la clôture** : dans les listes, les trophées passent devant (icônes 18 px, au plus 3 puis « +n »), les badges se rassemblent en petit groupe à côté ; sur la page de l'équipe, trophées en grand avec rareté, badges en dessous.

## 9. Carte d'équipe « jeu vidéo »

- Image téléchargeable (PNG) depuis la page publique de l'équipe : nom et numéro, catégorie, rang final dans le groupe, radar d'équipe (module 6b), trophées obtenus (et défis en cours si le tournoi n'est pas clos), badges, logos UFOLEP / UFOLEP 54 / structure (module 7), « Fais vivre le ballon ».
- Tournoi clos : au plus 9 emplacements de trophées ; au-delà, 8 trophées puis « +n ».
- Format carré adapté aux réseaux sociaux. Générée dans le navigateur (pas de traitement d'image côté serveur, contrainte Workers du module 7).
- Aucun nom de joueur·se.

## 10. Écran géant

- **Barre d'avancement** (§ 6.2) dans le bandeau.
- **Vue « Défis du tournoi »** ajoutée à la rotation des vues : défis collectifs et leur état.
- **Badges** dans le classement paginé (§ 4) ; après la clôture, trophées (§ 8).
- **Animations** :
  - Déclenchées seulement par des événements rares : défi d'équipe acquis, Meilleure attaque attribuée (fin d'un atelier), défi collectif réussi, Remontada.
  - Pas de limite par heure : la fréquence augmente d'elle-même vers la fin du tournoi.
  - Au moins **3 minutes** entre deux animations ; les événements arrivés entre-temps sont **regroupés** dans l'animation suivante (« 3 équipes ont réussi Muraille »).
  - Priorité quand plusieurs attendent : défi collectif, puis Remontada et Invaincus, puis les autres.
  - Jamais pendant une alerte « Changement de station » ou « Fin de la période » ; jamais pendant une annonce ou le podium pilotés par la table.
  - Durée 8 à 10 s, plein écran, de grande qualité ; son facultatif (même réglage que l'alerte de station) ; version fixe sous `prefers-reduced-motion`.
  - Détection : l'écran compare l'état des défis entre deux lectures des résultats. Au chargement de l'écran, l'état présent est considéré comme déjà annoncé (recharger ne rejoue rien). Un défi qui disparaît (correction) n'est pas annoncé.

## 11. Données

- **Figement 24 h** : table du figement (tournoi, liste des équipes, date) remplie par une tâche planifiée horaire (`pg_cron`, déjà utilisé par l'archivage).
- **Trophées** : table des trophées d'équipe (tournoi, équipe, code, atelier éventuel) et table des défis collectifs (tournoi, code, état), écrites par le serveur à la clôture ; lecture publique (anon) pour les tournois non brouillon.
- **Retard au lancement** : table `round_launch_delays` (tournoi, jour, tour, secondes), remplie au premier lancement de chaque tour par un déclencheur différé sur `live_state.launched`, lue par `public_gamification` (`launchDelays`).
- **Badges publics** : lecture publique des paliers par équipe, sans aucune donnée personnelle.
- Tout le reste est calculé à l'affichage à partir des lectures publiques existantes (résultats, planning publié, statuts, retards).

## 12. Laissé au constructeur

- Dessin des écussons de défis et des animations (dans la charte du module 7 : noir, blanc, jaune, rouge, Bebas Neue).
- Libellés courts des règles sur la carte de défis.
- Découpage des lectures publiques (nouvelle fonction ou extension de `public_results`).
