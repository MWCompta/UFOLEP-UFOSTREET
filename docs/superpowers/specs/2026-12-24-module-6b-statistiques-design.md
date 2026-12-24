# Module 6b — Statistiques, radar, audience, titre TIPO

- Date : 2026-12-24
- Statut : à valider
- Parent : `2026-11-30-plateforme-tournois-ufostreet-design.md` (§ Module 6) ; suite de 6a (clôture).
- Découpage : 6a clôture (fait), **6b** (ce document), 6c archivage, purge RGPD, tableau de bord de saison.

Mentions : **[Décidé]** = choisi par le porteur ; **[Mon choix]** = décision du concepteur, à corriger si besoin.

## 1. Intention

Donner au chargé de tournoi (et à l'architecte) les chiffres d'un tournoi, en direct pendant
la journée puis stables une fois le tournoi terminé : qui est venu, comment ça s'est joué,
comment l'organisation a tenu. Donner au public une page de statistiques sportives et quelques
chiffres agrégés, avec un radar par équipe. Compter les consultations de la page publique.

Ajouter le titre fédéral **TIPO** aux affiliations des joueur·ses. **[Décidé]**

## 2. Objectifs

1. Onglet **« Statistiques »** de l'espace tournoi (chargé + architecte) : participation, sport,
   organisation, audience ; export PDF « Bilan ». **[Décidé]**
2. Page publique **`/t/<slug>/statistiques`** : statistiques sportives, radar par équipe, quelques
   chiffres de participation agrégés, **sans** QPV/FRR ni affiliation. **[Décidé]**
3. **Compteur de consultations** de la page publique ; pas de pic de connexions simultanées
   (reporté). **[Décidé]**
4. **TIPO** : troisième affiliation (sans numéro), partout où licence/UFOPASS se saisit ou
   s'affiche. Valable pour une étape départementale, **pas pour la finale nationale** :
   avertissement sans blocage dans la qualification nationale. **[Décidé]**

## 3. Non-objectifs

- Statistiques de saison, comité, national ; fidélisation ; carte des participants ;
  « première participation vs déjà venues » (pas d'identité d'équipe d'un tournoi à l'autre) → 6c.
- Pic de connexions simultanées. **[Décidé : reporté]**
- Radar par joueur·se (spec parent : reporté).
- Tout traceur, cookie ou outil de mesure tiers.

## 4. Contraintes

- Aucun calcul de statistiques sur le serveur Cloudflare (10 ms de CPU par requête) : les
  calculs se font dans le navigateur ou dans la base.
- Données personnelles : aucune ne sort de la base pour les statistiques ; seuls des totaux.
  QPV/FRR, licences/UFOPASS/TIPO, droit à l'image : jamais publics.
- Petits effectifs : un total public n'est affiché que si le tournoi compte au moins
  **10 joueur·ses** participant·es ; en dessous, la section participation publique est masquée.
  **[Mon choix]** (évite qu'un total permette de reconnaître une personne.)
- Un tournoi non terminé et non archivé : chiffres « en direct » ; terminé : stables (les
  résultats sont figés par 6a ; même règle de temps que 6a : tous les créneaux comptent comme
  passés une fois le tournoi terminé).
- Migrations déjà en production : jamais modifiées ; nouvelles migrations seulement.

## 5. Approches

- **A. Tout dans le navigateur** (comme 6a) : le navigateur du chargé lit les fiches des
  joueur·ses et compte. Pas de nouvelle fonction en base, mais aucune statistique de
  participation possible sur la page publique.
- **B. Comptes de participation faits par la base, sport et organisation dans le navigateur.**
  Une fonction en base renvoie seulement des totaux, en deux versions (complète pour chargé et
  architecte, réduite pour le public). **[Décidé : B]**

## 6. Conception

### 6.1 TIPO

- Valeur d'affiliation `tipo`, libellé **« TIPO »**, sans numéro (le champ numéro est masqué et
  vidé, comme pour « Aucune »).
- Partout : formulaire d'équipe, inscription individuelle (joueur·se libre), modèle Excel
  (liste déroulante) et import, fiche équipe, exports 6a (Participants, Qualifiées : colonne
  « Licence / UFOPASS » renommée **« Licence / UFOPASS / TIPO »** et valeur « TIPO »).
- Contrainte et validations en base mises à jour (nouvelle migration qui remplace les
  contraintes et les fonctions d'inscription/import concernées).
- **Qualification nationale** : si l'équipe proposée ou confirmée compte des joueur·ses en TIPO,
  l'onglet Résultats affiche, sur la ligne de la catégorie :
  « 2 joueur·ses en TIPO : licence ou UFOPASS nécessaire pour la finale nationale. »
  (nombre réel, singulier « 1 joueur·se en TIPO »). Confirmer reste possible. **[Décidé]**
  L'export « Qualifiées » montre « TIPO » dans la colonne d'affiliation.

### 6.2 Participation (comptes faits par la base)

Périmètre : équipes **confirmées, présentes, forfait** (même périmètre que l'export
Participants de 6a) ; « présents » = statut présent. Pré-inscrites = toutes les équipes
inscrites hors refusées.

Totaux complets (chargé, architecte) :
- équipes et joueur·ses : inscrits, présents, forfaits, en liste d'attente ; **taux de présence**
  (présents / confirmés + présents + forfaits) ; inscrits en ligne vs sur place ;
- par catégorie : équipes, joueur·ses ;
- **âge** au premier jour du tournoi, moyenne et deux découpages **[Décidé]** :
  1. **par année** : moins de 11, 11, 12, 13, 14, 15, 16, 17, plus de 17 (tous les joueur·ses,
     éligibles ou non) ;
  2. **tranches des catégories** : 11–14 et 15–17 seulement (sans avant ni après ; les
     joueur·ses admis·es par dérogation n'y figurent pas). Pour chaque tranche, la répartition
     des affiliations (licence, UFOPASS, TIPO, aucune), pour voir qui est éligible au parcours
     national et affilié·e **[Mon choix, d'après la demande du porteur]** ;
- **genre** : F, M, X, non renseigné ; **part d'équipes mixtes** (au moins une F et un M) ;
- **géographie** : QPV, FRR, ni l'un ni l'autre, inconnu (par joueur·se, depuis l'adresse) ;
  10 communes les plus représentées (avec code postal) ; structures d'origine (nombre
  d'équipes par structure) ;
- **affiliation** : licences, UFOPASS, TIPO, aucune ; **repère 250** : « Licences + UFOPASS :
  N / 250 » (TIPO exclu du repère) **[Mon choix, d'après le cahier des charges]** ;
- **droit à l'image** : joueur·ses sans autorisation, et nombre d'équipes concernées.

Totaux publics (si ≥ 10 joueur·ses) : équipes, joueur·ses, par catégorie, âge moyen, filles /
garçons, communes représentées (nombre seulement). Rien d'autre.

Droits : version complète réservée à `can_manage_tournament` ; version publique ouverte
(anonyme) pour un tournoi non brouillon. Aucun nom, prénom, adresse, numéro dans les réponses.

### 6.3 Sport (calculé dans le navigateur)

À partir des mêmes données que les résultats (planning publié, résultats, phase finale) :
- **par équipe** : points, rang, V/N/D, points par famille d'ateliers, buts/points marqués et
  encaissés (ateliers à score en duel), plus large victoire, plus longue série de victoires,
  résultats rupture et 11 Story, parcours en phase finale ;
- **évolution du rang tour après tour** par groupe de classement (graphique en lignes) ;
- **radar par équipe** : un axe par famille d'ateliers présente dans le tournoi, valeur =
  points obtenus / maximum possible sur les rencontres jouées de cette famille, de 0 à 100 % ;
  comparaison possible avec une deuxième équipe du même groupe **[Mon choix]** ;
- **par atelier** : rencontres jouées, score moyen, part de nuls, taux de réussite (coopération /
  contrat), écart moyen ; « atelier le plus disputé » = plus petit écart moyen ;
- **meilleure attaque / défense** et **plus large victoire** du tournoi, par groupe.

Public : tout ce qui précède (aucune donnée personnelle).

### 6.4 Organisation (onglet chargé)

**Journal du chrono [Décidé : vraie mesure]** — l'outil enregistre désormais chaque action du
chrono en direct, avec son heure : lancement d'un créneau (tour, pause, phase finale), mise en
pause, reprise, arrêt, retard ajouté à la main (avec sa valeur). Une ligne par action, jamais
modifiée ensuite ; écrite par les fonctions du chrono existantes (`live_launch`,
`live_launch_final`, `live_pause`, `live_resume`, `live_stop`, `live_set_delay`), dans la même
transaction. Lecture réservée au chargé et à l'architecte.

À partir de ce journal, par journée :
- **début réel** = premier lancement de la journée ; **fin réelle** = fin du dernier créneau
  lancé (lancement + durée du créneau + temps de pause), ou l'arrêt s'il arrive avant
  **[Mon choix]** ;
- **durée prévue vs réelle**, **écart** (en minutes), **temps total en pause**, nombre de
  retards ajoutés à la main ;
- **retard cumulé** = somme des écarts des journées.

Une journée sans action dans le journal (tournoi joué avant la mise en ligne, ou sans le chrono
en direct) affiche « non disponible ».

Autres chiffres : nombre de corrections de score (en cours et après la fin), nombre de membres
du staff, rencontres saisies par atelier.

### 6.5 Audience

- Chaque ouverture d'une page publique du tournoi (`/t/<slug>` et ses sous-pages) ajoute 1 au
  compteur **du jour** pour ce tournoi, par un appel en base depuis le navigateur. Pas de
  cookie, pas d'identifiant de visiteur ; un rechargement compte. **[Mon choix]**
- Onglet chargé : total, et consultations par jour (barres).
- Non affiché publiquement.

### 6.6 Écrans

- **Onglet « Statistiques »** : visible dès que le tournoi n'est plus brouillon. Sections
  Participation, Sport, Organisation, Audience. Bouton « Bilan (PDF) » : participation complète,
  podiums, faits marquants sportifs, organisation, audience (pas de liste nominative).
- **Page publique** `/t/<slug>/statistiques`, liée depuis la page du tournoi et la page de
  résultats : sélecteur d'équipe pour le radar, évolution du rang, faits marquants, ateliers,
  chiffres agrégés.
- Graphiques dessinés par l'outil (SVG), sans bibliothèque de graphiques ; lisibles à 390 px ;
  chaque graphique a une alternative texte (tableau) pour les lecteurs d'écran. **[Mon choix]**

## 6.7 Précisions **[Mon choix]**

- TIPO satisfait le réglage « affiliation obligatoire » de l'inscription.
- Le radar ignore le doublement des points (défi à points doubles) : il ne dépasse jamais 100 %.
- Les joueur·ses libres sans équipe ne comptent pas dans les totaux de participation.

## 7. Laissé au constructeur

Découpage des fonctions, noms, forme exacte des réponses, mise en page des sections, textes
d'aide hors ceux cités ici.
