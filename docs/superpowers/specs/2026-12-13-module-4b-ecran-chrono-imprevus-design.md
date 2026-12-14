# Module 4b — Jour J : écran géant, chronomètre piloté, retard, atelier fermé

Date : 2026-12-13. Spécification générale : `2026-11-30-plateforme-tournois-ufostreet-design.md` (§ 9, § Module 4). Module 4a : `2026-12-10-module-4a-saisie-classement-design.md` (classement, délais, lecture publique).

Mentions : **[Décidé]** = validé par le porteur ; **[Proposition]** = choix du concepteur, modifiable par le constructeur sans changer ce qui est livré.

## 1. Intention

Le jour J, la table de marque tient le déroulé : elle lance chaque tour, le met en pause, absorbe un retard ou ferme un atelier, et tout le monde suit (écran géant, téléphones du public, staff) sans republier le planning ni recalculer à la main. L'écran géant fait vivre le tournoi : chronomètre, classements, derniers résultats, annonces, podium.

Succès : un retard de 12 min saisi (ou constaté au lancement) décale en moins de 10 s les horaires affichés, les délais de correction et le chronomètre sur tous les écrans ; l'écran géant affiche un résultat ou une commande de la table en moins de 3 s ; fermer un atelier retire ses rencontres du classement partout.

## 2. Buts, non-buts, anti-buts

Buts : chronomètre de rotation piloté par la table ; retard (décalage des créneaux suivants) ; atelier fermé ; écran géant public `/t/<slug>/ecran` piloté par la table (défilement, annonce, podium, alerte « Changement de station », son optionnel) ; chronomètre et retard visibles sur les pages publiques et staff.

Non-buts : chronomètre par atelier ; enchaînement automatique des tours ; phase finale (module 5) ; statistiques (module 6) ; temps réel sur les téléphones du public (ils restent à 10 s).

Anti-buts : un chronomètre qui tourne seul sans que la table l'ait lancé **[Décidé]** ; un retard qui oblige à republier le planning ou change sa version ; une donnée de joueur·se, un motif ou un auteur sur l'écran géant ; une page publique au-delà de 10 ms de calcul serveur ; un canal temps réel qui expose des tables privées.

## 3. Contraintes

- Celles du module 4a (Cloudflare 10 ms, conventions base, logique pure dans `src/domain/`, mobile d'abord, français).
- Migrations ≤ `20261210001000` en production : ne jamais les modifier. Nouvelle migration : `20261213001100_live.sql` ; les fonctions existantes à changer (`_result_deadline`, `public_results`, `staff_results`, `save_match_result`…) sont redéfinies dans cette nouvelle migration.
- Offre gratuite Supabase : Realtime limité en connexions simultanées (200) ; seuls l'écran géant et la table s'y abonnent.

## 4. Approches

**Retard** [Proposition retenue : A]

| | Approche | Compromis |
|---|---|---|
| **A (retenue)** | Le retard est un décalage stocké par jour (minutes + à partir de quel créneau), appliqué à la lecture partout (pages, délais SQL et TS, repos, chrono). | Planning publié et PDF intacts ; une fonction pure de décalage partagée ; le SQL doit appliquer la même règle. |
| B | Republier un planning aux horaires décalés. | Change la version, invalide les PDF imprimés, risque sur les rencontres déjà saisies. Écarté. |

**Direct de l'écran géant** [Décidé : direct continu si peu coûteux ; Proposition retenue : A]

| | Approche | Compromis |
|---|---|---|
| **A (retenue)** | Supabase Realtime *broadcast* : la base envoie un simple signal « changé » sur le canal du tournoi après chaque écriture utile (résultat, chrono, annonce, fermeture) ; l'écran relit alors les RPC publiques (anti-rebond 1 s). Relecture de secours toutes les 10 s. | Une connexion par écran ; aucune table exposée (le signal ne contient rien) ; affichage < 3 s. |
| B | Realtime *Postgres Changes* sur les tables. | Exige un droit de lecture anon sur des tables privées. Écarté. |
| C | Relecture toutes les 2–3 s. | Simple, quelques centaines de requêtes/heure pour un écran ; gardé comme repli si le broadcast est indisponible. |

## 5. Comportement

### 5.1 Chronomètre piloté par la table [Décidé : la table est maîtresse]

État du déroulé, un par tournoi : `idle` (rien de lancé), `running`, `paused`, `over` (créneau terminé, en attente du lancement suivant).

- **Lancer** : la table choisit le créneau à lancer (par défaut le premier créneau du jour non encore lancé, ordre du déroulé ; elle peut en choisir un autre du jour). Le chrono démarre à l'instant du clic.
- **Durées** : créneau de rotation → phase « Jeu » = plus longue durée d'atelier (`workshops.duration_minutes`) parmi les ateliers de ce tour, plafonnée à la longueur du créneau ; puis phase « Changement de station » jusqu'à la fin du créneau (longueur = fin − début prévus). Bloc rupture → phase « Jeu » = durée de l'atelier de rupture (ou longueur du bloc si plusieurs/aucun), puis « Changement ». Autre bloc (pause, repas, cérémonie, 11 Story) → une seule phase de la longueur du bloc **[Proposition]**.
- **Pause / Reprendre** : le décompte se fige ; à la reprise, la durée de pause s'ajoute au retard du jour (5.2).
- **Arrêter** : termine le créneau tout de suite (`over`).
- **Fin** : à 0 le chrono s'arrête et affiche « En attente du tour suivant » ; il ne démarre jamais seul.
- Sans aucun lancement, rien ne décompte : l'affichage montre les horaires prévus (décalés du retard éventuel).
- Fin de la phase « Jeu » : alerte « Changement de station » (5.4).

### 5.2 Retard

- Retard du jour J = un décalage en secondes, positif ou négatif **[Proposition : négatif permis, un tour lancé en avance avance aussi la suite]**, appliqué à toutes les entrées du déroulé de ce jour dont le début prévu est ≥ au début prévu du créneau de référence (le dernier créneau lancé, ou celui choisi par la table pour un ajustement manuel). Les créneaux antérieurs gardent leurs horaires.
- **Au lancement** : retard du jour := instant du lancement − début prévu du créneau lancé (le retard se constate tout seul).
- **À la reprise après pause** : retard += durée de la pause.
- **Ajustement manuel** : boutons « +5 min », « −5 min » et saisie libre « retard de N min » sur la table.
- Effets : horaires affichés (pages publiques planning/équipe/atelier, saisie, table, écran), délais de correction (SQL `_result_deadline` et TS `editDeadline`/`currentRound`, même règle), points de repos (fin de tour décalée). Les PDF ne changent pas.
- Affichage : bandeau « Retard : +12 min » sur les pages publiques et staff quand le retard du jour n'est pas nul ; heures décalées affichées, heure prévue barrée à côté **[Proposition]**.

### 5.3 Atelier fermé [Décidé : option C]

- La table (ou le chargé) ferme un atelier, avec un motif interne (jamais public). Effet immédiat : **toutes** ses rencontres, déjà jouées comme à venir, sont **neutralisées** : elles ne comptent plus au classement (ni points, ni joué, ni V/N/D, ni différence, ni cartes Double point), et ses rencontres à venir ne se saisissent plus (code `WORKSHOP_CLOSED`).
- Les résultats déjà saisis restent en base ; **Rouvrir** l'atelier les fait recompter. Fermeture et réouverture sont tracées (audit).
- Une équipe prévue sur l'atelier fermé n'est pas « au repos » : pas de points de repos pour ce créneau.
- Une carte coach jouée sur un atelier fermé reste consommée **[Proposition]**.
- Public : page atelier « Atelier fermé », planning et parcours d'équipe barrent l'atelier ; l'écran géant l'annonce dans les derniers résultats.

### 5.4 Écran géant `/t/<slug>/ecran`

- Page publique 16:9 plein écran, sans donnée de joueur·se. Bandeau haut : nom du tournoi, chrono (créneau, phase, mm:ss), retard.
- Défilement automatique toutes les 15 s **[Proposition]** : un écran de classement par catégorie (paginé si trop d'équipes), derniers résultats (10), prochain évènement (prochain créneau, heure décalée).
- Pilotage depuis la table : **Annonce** (texte ≤ 280 caractères, plein écran jusqu'à retrait), **Podium** (3 premiers de chaque catégorie, arrête le défilement jusqu'à retrait), **Reprendre le défilement**.
- **Alerte** « Changement de station » : plein écran 10 s à la fin de la phase « Jeu ». **Son** optionnel : bouton « Activer le son » sur l'écran (le navigateur exige un clic).
- Bouton plein écran ; le décompte tourne localement chaque seconde à partir de l'état lu.

### 5.5 Pages publiques et staff

Classement, équipe, atelier, saisie, table : bandeau chrono compact + retard, calculé localement à partir de l'état lu avec les résultats (10 s pour le public, broadcast pour la table **[Proposition]**).

### 5.6 Droits

Lancer, pause, reprise, arrêt, retard, fermeture/réouverture, annonce, podium : table de marque (`scorekeeper`, `full`) et chargé (même garde que la table en 4a). Rien n'est accessible à anon hors lecture.

## 6. Précisions pour le constructeur

1. **Données** : état du déroulé (créneau lancé, horodatages de lancement/pause, durées des phases figées au lancement), retards par jour (secondes + créneau de référence), fermeture d'atelier (horodatage + motif, rouvrable), écran (mode `rotation | announcement | podium`, texte d'annonce). Lecture publique : `public_results` (ou une RPC sœur) renvoie l'état du déroulé, les retards, les ateliers fermés et l'état de l'écran ; jamais le motif ni l'auteur.
2. **Une seule règle de décalage**, pure, dans `src/domain/` (TS) et reproduite en SQL pour `_result_deadline`, testée sur les mêmes cas.
3. **Signal temps réel** : envoyé par la base (déclencheurs) sur un canal public par tournoi, sans contenu ; un faux signal ne provoque qu'une relecture.
4. **Classement** : `computeStandings` ignore les rencontres des ateliers fermés ; le repos n'est pas accordé pour un créneau passé sur un atelier fermé.
5. Choix de mise en page de l'écran, des couleurs et du son laissés au constructeur (lisible à 10 m, contraste fort).
