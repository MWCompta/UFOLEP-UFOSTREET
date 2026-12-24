# Module 6c — Tournoi qualifiant, archivage, tableau de bord de saison

- Date : 2026-12-24
- Statut : validé par le porteur (2026-12-24), avec doublons, badges et option modifiable jusqu’à l’archivage
- Parent : `2026-11-30-plateforme-tournois-ufostreet-design.md` (§ Module 6, § 11) ; suite de 6a (clôture) et 6b (statistiques).
- Découpage : 6a clôture (fait), 6b statistiques (fait), **6c** (ce document). Module 7 (identité graphique) réservé à part (§ 17 du parent).

Mentions : **[Décidé]** = choisi par le porteur ; **[Mon choix]** = décision du concepteur, à corriger si besoin.

## 1. Intention

Après le tournoi : le ranger (archivage) et en tirer un bilan de saison pour le comité et le
national. Avant le tournoi : dire dès la création si ce tournoi envoie une équipe à la finale
nationale (Paris), car certains tournois intermédiaires ne qualifient que pour une finale
départementale, qui seule enverra ensuite une ou plusieurs équipes à Paris. **[Décidé]**

## 2. Objectifs

1. **Option « Tournoi qualifiant pour la finale nationale »** (oui / non) à la création du
   tournoi. Oui : tout reste comme aujourd'hui. Non : la partie « Équipes qualifiées pour la
   finale nationale » (module 6a) disparaît. **[Décidé]**
2. **Archivage** : le chargé archive un tournoi terminé ; à défaut, la base l'archive
   automatiquement **30 jours** après la fin, par une tâche planifiée chaque nuit. **[Décidé :
   tâche planifiée dans la base]**
3. **Tableau de bord de saison** : chiffres cumulés d'une saison, au niveau national, d'un
   comité, avec comparaison des tournois, liste des communes, **fidélisation** et export Excel.
   **[Décidé, fidélisation comprise]**
4. **Personnes en double possible** : alerte sur les fiches presque identiques (faute de frappe
   dans le nom, le prénom ou la date de naissance), avec décision humaine « même personne » /
   « personnes différentes ». **[Décidé]**
5. **Badges de fidélité** sur les joueur·ses, visibles du chargé à l'inscription : déjà venu·e
   à un UFOSTREET dans un autre département, et nombre d'UFOSTREET déjà faits. **[Décidé]**

## 3. Non-objectifs

- **Effacement / anonymisation des données personnelles : rien n'est programmé.** Les données
  sont conservées telles quelles. Question **en attente** de l'avis des responsables RGPD de
  l'UFOLEP ; à traiter dans un module ultérieur. **[Décidé]** (Le § 10 « Archivage … purgées
  après 12 mois » et le § 11 du parent restent des propositions non retenues pour l'instant.)
- Carte des participant·es. **[Mon choix : reporté]**
- Fusion automatique des fiches en double ; modification des fiches par la détection de doublons.
- Désignation automatique des équipes qualifiées pour une finale départementale (les points
  bonus 0/2/4 du module 5 couvrent ce besoin).
- Classement cumulé « UFOSTREET LEAGUE » (§ 15 du parent).
- Tableau de bord public : il est réservé aux comptes (architecte, responsables de comité,
  chargé·es de tournoi).

## 4. Contraintes

- Serveur Cloudflare : 10 ms de CPU par requête. Les comptes de saison sont faits **par la
  base** (fonction qui renvoie des totaux), la mise en forme et l'export Excel **dans le
  navigateur**. Même principe que 6b.
- Aucune donnée personnelle ne sort de la base pour le tableau de bord : uniquement des totaux,
  des noms de tournois, de comités et de communes.
- Conventions de la base inchangées : RLS partout, fonctions `security definer set
  search_path = ''`, droits révoqués puis accordés au minimum, codes d'erreur P0001 traduits.
- Migrations déjà en production (jusqu'à `20261227001900`) : jamais modifiées.

## 5. Approches

**Archivage automatique**
- **A. Tâche planifiée dans la base** (extension `pg_cron` de Supabase, disponible mais non
  installée en production) : chaque nuit, archive les tournois terminés depuis plus de 30 jours.
  Fiable, indépendant des visites. Demande d'activer l'extension par la migration. **[Décidé : A]**
- B. Archivage à la consultation (au premier passage dans l'espace après 30 jours) : rien à
  activer, mais dépend des visites.

**Comptes du tableau de bord** **[Mon choix]**
- Calculés à la demande par la base sur les fiches de la saison (rien n'est effacé, donc les
  chiffres restent justes et à jour). Pas d'instantané figé à la clôture.

## 6. Conception

### 6.1 Option « Tournoi qualifiant pour la finale nationale »

- Formulaire de création : question obligatoire, sans réponse pré-cochée **[Mon choix]** :
  « Ce tournoi désigne-t-il l'équipe (ou les équipes) envoyée(s) à la finale nationale ? »
  Oui / Non, avec une aide d'une ligne : « Non pour un tournoi intermédiaire qui qualifie
  seulement pour une finale départementale. »
- Modifiable par le chargé (et l'architecte) dans les informations du tournoi jusqu'à
  l'**archivage**, à tout statut, que des équipes soient inscrites ou non ; figée une fois le
  tournoi archivé. **[Décidé]**
- Tournois existants : considérés **qualifiants** (comportement actuel inchangé) **[Mon choix]**.
- Duplication d'un tournoi : l'option est recopiée **[Mon choix]**.
- Stockage : réglage du tournoi (`settings`), valeur par défaut « oui » à la lecture pour les
  tournois sans ce réglage. **[Mon choix]**
- Effets quand « Non » :
  - onglet Résultats : la section « Équipes qualifiées pour la finale nationale », son export
    et l'avertissement TIPO (qui ne concerne que la finale nationale) ne s'affichent pas ;
  - la base refuse toute confirmation de qualification nationale pour ce tournoi (nouveau code
    d'erreur traduit, p. ex. « Ce tournoi n'est pas qualifiant pour la finale nationale. ») ;
  - si des qualifications sont confirmées (tournoi terminé), le passage à « Non » est refusé
    tant qu'elles existent : les annuler d'abord **[Mon choix]**.
- Le bilan PDF et les statistiques (6b) ne changent pas.

### 6.2 Archivage

- **Manuel** : bouton « Archiver le tournoi » pour le chargé (et l'architecte) sur un tournoi
  « Terminé », avec confirmation : « Le tournoi passera en lecture seule pour tout le monde.
  Cette action est définitive. » Pas de retour en arrière (la base n'autorise que
  Terminé → Archivé). **[Décidé : bouton chargé]**
- **Automatique** : chaque nuit (heure de Paris, vers 3 h) **[Mon choix]**, un tournoi
  « Terminé » passe « Archivé » quand **30 jours** sont écoulés depuis la plus tardive de ces
  deux dates : sa date de fin prévue, sa date de clôture réelle (passage à « Terminé », lue dans
  le journal du chrono de 6b quand elle existe) **[Mon choix]** — un tournoi clôturé en retard
  n'est donc pas archivé la nuit même. L'action est tracée comme un archivage par le système.
- **Suspension** **[Décidé]** : un tournoi **qualifiant** dont au moins une catégorie n'a pas
  d'équipe confirmée pour la finale nationale n'est **pas** archivé automatiquement. Le chargé
  voit « Archivage automatique suspendu : qualification nationale à confirmer ». Une catégorie
  sans aucune équipe classée ne bloque pas **[Mon choix]**.
- **Archiver quand même, en un clic** **[Décidé]** :
  - pour un tournoi : le chargé ou l'architecte archive avec le bouton « Archiver le tournoi »,
    même sans qualification confirmée (la confirmation rappelle qu'aucune qualification ne
    pourra plus être confirmée) ;
  - pour l'ensemble : l'architecte dispose d'une liste **« Archivage suspendu »** (filtre :
    tournois terminés, délai de 30 jours écoulé, suspendus pour qualification à confirmer ;
    filtre par comité et par saison) avec un bouton **« Archiver tous ces tournois »** et une
    confirmation indiquant leur nombre. Seuls les tournois affichés par le filtre sont archivés.
- Un tournoi archivé :
  - reste visible au public : résultats, classement, statistiques (déjà le cas pour 6a/6b) ;
  - est en lecture seule pour tous : plus de correction de résultat, plus de confirmation ou
    d'annulation de qualification (déjà prévu par 6a), plus de modification des informations,
    équipes, joueur·ses, planning ;
  - les accès staff encore valides sont révoqués à l'archivage **[Mon choix]** ;
  - exports (Excel, PDF, bilan) toujours disponibles pour le chargé et l'architecte.
- Le chargé voit, sur un tournoi terminé, « Archivage automatique le <date> » sous le bouton.
- Liste « Mes tournois » : les archivés restent listés, avec leur statut.

### 6.3 Tableau de bord de saison

**Accès et périmètre**
- Page « Saison » dans l'espace connecté (lien depuis « Mon espace »).
- Architecte : vue **nationale** (tous comités) ou un **comité** au choix.
- Responsable de comité et chargé·e de tournoi : le ou les comités auxquels ils sont rattachés.
- Sélecteur de saison (par défaut la saison en cours).
- Tournois pris en compte **[Décidé]** :
  - chiffres de participation (présence, âges, filles/garçons, affiliations, QPV, communes,
    fidélisation…) : uniquement les tournois **terminés ou archivés** de la saison et du
    périmètre ;
  - tableau comparatif : tous les tournois non brouillons ; les tournois à venir ou en cours y
    figurent avec leurs inscrit·es, signalés « à venir » / « en cours ».
- Pour un tournoi terminé, les comptes suivent les définitions de 6b (participant·es =
  joueur·ses des équipes confirmées, présentes ou forfait), pour que ses chiffres soient les
  mêmes dans son onglet Statistiques et dans le tableau de bord.

**Chiffres affichés**
- Totaux de la saison : tournois (par statut), équipes inscrites, participant·es, présent·es,
  taux de présence, filles / garçons, part d'équipes mixtes, âge moyen, tranches d'âge
  (par année et 11-14 / 15-17, comme 6b), Licences, UFOPASS, TIPO, sans affiliation,
  repère « Licences + UFOPASS : N / 250 » par tournoi, part QPV / FRR, droit à l'image,
  inscrites en amont / sur place.
- **Fidélisation** :
  - une personne est reconnue d'un tournoi à l'autre par **nom + prénom + date de
    naissance**, sans tenir compte des majuscules, accents ni espaces superflus ;
  - « venu·e » = joueur·se d'une équipe **présente** (une équipe forfait ne compte pas)
    **[Décidé]** ;
  - chiffres : personnes distinctes venues sur la saison ; personnes venues à 2 tournois ou plus ;
    pour chaque tournoi, part de participant·es déjà venu·es à un tournoi **antérieur** de la
    saison dans le périmètre affiché ;
  - limite affichée : une faute de frappe dans un nom ou une date fait compter deux personnes.
- **Comparaison des tournois** : un tableau, une ligne par tournoi : nom, comité (en vue
  nationale), date, statut, qualifiant national oui/non, équipes, participant·es, taux de
  présence, part de filles, Licences + UFOPASS, part déjà venu·es. Lien vers l'onglet
  Statistiques du tournoi.
- **Communes** : liste des communes (regroupées comme 6b : code postal + nom normalisé) avec
  le nombre de participant·es, triée par nombre.
- États vides : saison sans tournoi → « Aucun tournoi pour cette saison » ; valeurs non
  calculables → « — » (jamais NaN).

**Export**
- « Exporter (Excel) » : un classeur avec les totaux, le tableau des tournois et les communes.
  Aucune donnée nominative. Construit dans le navigateur (exceljs, comme les exports existants).

### 6.4 Personnes en double possible

- Section « Personnes en double possible » du tableau de bord de saison. **[Décidé : alerte +
  décision humaine, pas de fusion automatique]**
- Périmètre de lecture : l'architecte voit tout ; un responsable de comité ou un chargé ne voit
  que les paires dont **les deux** fiches viennent de tournois de son ou ses comités (aucun nom
  d'un autre comité n'est montré). **[Mon choix]**
- Paires détectées entre deux fiches de **tournois différents** (même dispositif) :
  - même date de naissance, et nom + prénom presque identiques (une ou deux lettres d'écart,
    accents, majuscules, espaces et tirets ignorés) ;
  - ou nom + prénom identiques (normalisés), et date de naissance différente d'un seul chiffre
    ou jour/mois inversés.
  - Les fiches strictement identiques (après normalisation) ne sont pas des doublons : c'est la
    même personne, reconnue automatiquement.
- Affichage d'une paire : prénom nom, date de naissance, tournoi et date de chaque fiche.
- Décisions : « C'est la même personne » (lien enregistré, les deux fiches comptent pour une
  seule personne dans la fidélisation et les badges) ; « Personnes différentes » (l'alerte
  disparaît). Décision réversible depuis une liste « Décisions prises ». Qui décide : toute
  personne qui voit la paire. Décision tracée (auteur, date). **[Mon choix]**
- **Les fiches ne sont jamais modifiées** par cette fonction.
- Extensions Supabase nécessaires : `fuzzystrmatch` (distance entre deux textes, pour « une ou
  deux lettres d'écart ») et `unaccent` (accents), activées par migration comme `pg_cron`.
  **[Mon choix]**
- Pas d'alerte au moment de l'inscription qui montrerait d'autres personnes au chargé.

### 6.5 Badges de fidélité

- Calculés pour chaque joueur·se d'un tournoi, à partir des **participations passées** : une
  participation = la personne était dans une équipe **présente** d'un tournoi **terminé ou
  archivé** du **même dispositif** (UFOSTREET), de date de fin antérieure au début du tournoi
  courant, **toutes saisons et tous comités confondus**. Même reconnaissance de la personne que
  la fidélisation (nom + prénom + date de naissance normalisés, plus les liens « même
  personne » de 6.4). **[Décidé : passé et autres départements ; règles de calcul = Mon choix]**
- **Badge « Autre département »** : au moins une participation passée dans un tournoi d'un
  **autre comité** que celui du tournoi courant. Discret, de forme différente des badges de
  nombre. **[Décidé]**
- **Badges de nombre**, selon le nombre N d'UFOSTREET déjà faits (le badge le plus élevé atteint
  est seul affiché) : N = 1 (2e participation), 2, 3, 4, 5, 7, 10, 15, 20. **[Décidé]**
  Lecture retenue : « ayant fait déjà N UFOSTREET » ; la mention « lorsqu'ils s'inscrivent à leur
  quatrième » pour N = 2 est lue comme la troisième participation. **[Mon choix, à corriger]**
- Apparence : neuf badges de nombre de plus en plus travaillés (couleurs, bordure, motif,
  étoiles) — tous soignés, les plus hauts nettement plus beaux ; chiffre lisible au centre ;
  libellé accessible (« 3e UFOSTREET », « 10 UFOSTREET déjà faits »…) ; dessinés en SVG dans
  le code (pas d'image téléversée). Le module 7 pourra les retoucher. **[Décidé : de plus en plus
  beaux ; dessin = Mon choix]**
- Où : à côté du nom du·de la joueur·se dans l'onglet Équipes (liste et fiche équipe) et dans
  les inscriptions en attente, pour le chargé et l'architecte uniquement. Jamais sur les pages
  publiques ni dans les exports. Le badge n'indique ni le nom ni le lieu des tournois passés.
  **[Mon choix]**
- Calcul par la base (une fonction qui renvoie, pour un tournoi, les badges par joueur·se),
  réservée à ceux qui gèrent le tournoi.

## 7. Ce qui reste au constructeur

- Noms exacts des fonctions, du réglage, du code d'erreur et de la tâche planifiée.
- Placement précis du bouton « Archiver » (onglet Résultats ou en-tête du tournoi) et du lien
  « Saison ».
- Mise en forme du tableau de bord (réutiliser les composants de 6b : graphiques en barres,
  tableaux) ; lisible à 390 px sans défilement horizontal de la page.
- Vérification locale de `pg_cron` (image Supabase locale) et procédure d'activation en
  production dans `docs/deploiement.md`.
