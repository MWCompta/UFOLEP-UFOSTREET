# Module 6a — Clôture du tournoi : résultats, exports, qualification nationale

Statut : conception validée par le porteur le 2026-12-23 (sous réserve de la relecture).
Référence : conception générale `2026-11-30-plateforme-tournois-ufostreet-design.md`, §10 Module 6.

## 1. Intention

Quand un tournoi est terminé, le comité doit pouvoir montrer et transmettre ses résultats :
- aux jeunes et aux structures, une page de résultats publique et permanente (souvenir, fierté) ;
- au comité et aux partenaires, des exports (résultats, participants) et un palmarès imprimable ;
- au national UFOLEP, la liste des équipes qualifiées pour la finale nationale avec leur effectif.

Le module 6 complet est découpé : **6a** (ce document), **6b** statistiques / radar / compteur
d'audience, **6c** archivage, purge RGPD et tableau de bord de saison.

## 2. Objectifs, non-objectifs, anti-objectifs

Objectifs
- Page de résultats publique permanente dès que le tournoi est « Terminé ».
- Exports Excel (résultats, participants), palmarès PDF, export des qualifiées.
- Qualification nationale : une équipe par catégorie, proposée par l'outil, confirmée par le chargé.
- Bouton « Terminer le tournoi / voir les résultats » avec avertissement.
- Correction d'un score après la clôture, avec motif obligatoire.

Non-objectifs (6a)
- Statistiques, radar, compteur de consultations (6b).
- Archivage, purge des données des mineurs, tableau de bord (6c).
- Envoi automatique au national (le chargé transmet le fichier lui-même).

Anti-objectifs
- Aucune donnée personnelle sur une page publique (les qualifiées n'y figurent que par le nom d'équipe).
- Deux versions des résultats qui divergent (page, exports et palmarès lisent la même source).
- Changer l'affichage ou le comportement d'un tournoi non terminé.

## 3. Contraintes

- Pile existante : Next.js 16, Supabase (RLS, RPC `security definer set search_path=''`), Cloudflare
  Workers (10 ms de CPU par requête : exports et PDF fabriqués dans le navigateur, comme les PDF du
  planning — `pdfmake`, `exceljs` déjà présents).
- Migrations ≤ 20261225001500 en production, jamais modifiées ; nouvelles migrations seulement.
- Codes d'erreur P0001 traduits dans `src/lib/tournaments/errors.ts`, journal d'audit par identifiants.
- Groupes de rencontre (module précédent) : un groupe fusionné « Jusqu'à la fin » a un seul podium ;
  la qualification nationale reste **par catégorie**.

## 4. Approches considérées

- **A. Résultats calculés à partir des données du tournoi [Décidé]** : la page, les exports et le
  palmarès se calculent à partir des scores enregistrés (mêmes lectures que le classement public).
  Seules les décisions de qualification nationale sont enregistrées. Une correction de score se
  répercute partout. La purge 6c ne touche que les données des joueur·ses, pas les scores ni les noms
  d'équipes.
- B. Photo figée des résultats à la clôture : page immuable, mais une correction impose de reprendre
  la photo et deux versions peuvent diverger. Écartée.
- C. Fichiers statiques générés à part : rien de plus que B, déploiement plus complexe. Écartée.

## 5. Conception

### 5.0 Terminer le tournoi

- Pendant « En cours », tout ce qui compose le classement reste modifiable par le chargé et la
  table de marque (scores, forfaits, 11 Story, bonus, cartes coachs, statuts d'équipe) : le temps
  laissé pour compléter ou finaliser des résultats après le dernier match est à leur main.
  [Décidé]
- Le chargé clique sur **« Terminer le tournoi / voir les résultats »** (remplace le simple
  changement de statut vers « Terminé »). C'est l'étape qui grave les résultats. [Décidé]
- Le bouton reste utilisable à tout moment, même si tout n'est pas joué (par exemple pour tester
  un tournoi en un clic). [Décidé : option c] Avant validation, un **avertissement** liste ce qui
  n'est pas terminé : rencontres préliminaires sans résultat, phases finales non qualifiées ou non
  terminées, par catégorie / groupe. Rien n'est bloqué.
- Une catégorie (ou un groupe) incomplète est affichée **« Résultats incomplets »** sur la page
  publique, dans les exports et le palmarès ; aucune qualifiée nationale n'y est proposée (le chargé
  peut toujours en désigner une, avec motif).
- Après « Terminé », **tout ce qui change le classement est figé** en base : statut d'une équipe,
  bonus, changement de catégorie, suppression d'équipe, 11 Story, cartes coachs. Restent possibles :
  les tirages au sort d'égalité (déjà permis après la fin, module 4a) et la modification des
  coordonnées des joueur·ses (utile à l'export national). [Mon choix, à vérifier]
- Seule exception : la correction avec motif du §5.4.

### 5.1 Page de résultats publique

- À l'adresse publique du tournoi (`/t/<slug>`), quand le statut est « Terminé » ou « Archivé »,
  l'accueil devient la page de résultats ; le lien reste valable ensuite.
- Contenu :
  - en-tête du tournoi (nom, dates, lieu, mention « Terminé ») ;
  - **podiums** : un par catégorie, ou un par groupe fusionné « Jusqu'à la fin » ;
  - **classement final** par catégorie / groupe : places décidées par la phase finale d'abord, puis
    classement préliminaire (règle existante §8 de la conception générale) ;
  - **tous les scores** : rencontres préliminaires tour par tour, puis la phase finale ;
  - **qualifiées pour la finale nationale** : nom d'équipe par catégorie, seulement une fois
    confirmées par le chargé.
- Le planning n'est plus mis en avant mais reste accessible (lien secondaire).
- Un tournoi sans phase finale : le podium est le haut du classement préliminaire.
- Mobile d'abord (pas de défilement horizontal à 390 px), comme les autres pages publiques.

### 5.2 Onglet « Résultats » de l'espace du chargé

Visible quand le tournoi est « Terminé » (et « Archivé », en lecture seule). Réservé au chargé du
tournoi et à l'architecte.

- **Exports**
  - *Résultats (Excel)* : une feuille par catégorie / groupe avec le classement final (place,
    équipe, points, victoires / nuls / défaites, bonus) ; une feuille « Rencontres » (tour, atelier,
    équipes, score, forfait), phase finale comprise.
  - *Participants (Excel)* : équipes qui ont pris part au tournoi (confirmées, présentes ou
    forfait) et leurs joueur·ses, avec toutes leurs données d'inscription ; inscriptions en attente,
    refusées, en liste d'attente et inscrit·es individuel·les sans équipe exclues (moins de données
    de mineurs en circulation). [Mon choix, à vérifier]
    Avertissement avant téléchargement : le fichier contient des données de mineurs.
  - *Palmarès (PDF)* : aux couleurs UFOSTREET, podiums de chaque catégorie / groupe, classement
    final, qualifiées confirmées.
- **Qualification nationale** (§5.3).
- **Corriger un score** (§5.4).

### 5.3 Qualification nationale

- Règle du cahier des charges : **une équipe qualifiée par tournoi et par catégorie**.
- L'outil **propose** pour chaque catégorie l'équipe la mieux classée de cette catégorie au
  classement final ; dans un groupe fusionné, la mieux classée de cette catégorie dans le classement
  du groupe.
- Le chargé **confirme** la proposition, ou **désigne une autre équipe de la même catégorie** avec un
  **motif obligatoire** (désistement…).
- Une confirmation peut être **annulée** tant que le tournoi n'est pas archivé.
- Chaque décision est enregistrée (catégorie, équipe, proposée ou désignée, motif, auteur, date) et
  tracée au journal d'audit (identifiants seulement).
- Si un score corrigé après coup change l'équipe proposée, la confirmation existante n'est pas
  modifiée ; l'onglet signale l'écart (« La proposition a changé depuis la confirmation »).
- **Export des qualifiées (Excel)** : une ligne par jeune des équipes confirmées : catégorie, équipe,
  nom, prénom, date de naissance, adresse postale (numéro, voie, code postal, commune), type
  (licence / UFOPASS / aucun) et numéro s'il existe. [Décidé : liste fournie par le porteur]

### 5.4 Correction d'un score après la clôture

- Un tournoi « Terminé » se corrige directement, sans changer de statut, **motif obligatoire**.
  [Décidé]
- Corrigeables : **scores et forfaits** des rencontres préliminaires et de phase finale
  (un résultat peut devenir forfait ou l'inverse) — pas 11 Story, bonus ni cartes coachs —, avec
  **les mêmes verrous que pendant le tournoi** (par exemple, une rencontre préliminaire d'une catégorie qualifiée pour la
  phase finale reste verrouillée). [Proposition validée]
- La correction est inscrite au journal des corrections existant (`result_corrections`, avant /
  après / motif) ; page publique, exports et palmarès en tiennent compte.
- Tournoi « Archivé » : aucune correction.

## 6. Ce qui reste au constructeur

- Mise en page exacte de la page de résultats, de l'onglet et du palmarès (dans la charte existante).
- Égalité ou forfait de l'équipe la mieux classée pour la qualification nationale : l'onglet le
  signale et le chargé choisit.
- Seuls le chargé du tournoi et l'architecte corrigent après la clôture.
- Le point d'entrée de la correction après clôture (réutiliser la saisie existante de la table de
  marque ou un formulaire de l'onglet), tant que le motif est obligatoire et les verrous identiques.
- Noms des fichiers exportés, ordre des colonnes non listées ci-dessus.
- Structure de stockage des décisions de qualification nationale.
