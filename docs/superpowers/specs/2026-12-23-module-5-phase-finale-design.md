# Module 5 — Phase finale

Date : 2026-12-23. Spécification générale : `2026-11-30-plateforme-tournois-ufostreet-design.md` (§ 8 « Classement final », § Module 5). S'appuie sur le module 4a (classement préliminaire, tirage de départage, corrections) et le module 4b (chrono piloté, écran géant, signal temps réel, retard).

Mentions : **[Décidé]** = validé par le porteur ; **[Proposition]** = choix du concepteur, modifiable par le constructeur sans changer ce qui est livré.

## 1. Intention

Après la rotation, la table de marque conduit la phase finale de chaque catégorie sans papier : elle qualifie les équipes d'après le classement préliminaire, le tableau se construit seul, chaque rencontre se joue en périodes chronométrées, le score cumulé s'affiche en direct sur l'écran géant et les téléphones, le vainqueur avance automatiquement, et le classement final s'établit à la dernière rencontre.

Succès : sur un tournoi « demi-finales + finale », la table qualifie une catégorie en un geste, lance chaque période depuis le chrono, saisit le score d'une période en quelques touches ; l'écran géant montre le score cumulé en moins de 3 s ; à la fin de la finale, la page classement affiche le classement final (places de la phase finale, puis le reste du préliminaire) et le podium de l'écran géant le reprend.

## 2. Buts, non-buts, anti-buts

Buts :
- Les formats déjà paramétrables (page « Format », module 2) sauf « Personnalisé » : Aucune, Finale seule, Demi-finales + finale (petite finale en option), Quarts + demi + finale (petite finale et matchs de classement 5–8 en option), Tableau complet (exemptions si effectif non puissance de 2, petite finale en option), Matchs de classement pour tous, Poule finale.
- Une phase finale **par catégorie** (le classement est établi par catégorie).
- Rencontres composées de périodes (activité, durée, mode de score), pré-remplies par les gabarits UFOSTREET, modifiables avant le lancement ; score cumulé.
- Règle d'égalité du tournoi (mort subite / tirs au but, prolongation, meilleur classement préliminaire).
- Chrono de la table pour chaque période ; saisie période par période ; direct sur l'écran géant et page publique.
- Classement final public ; podium de l'écran géant sur le classement final.
- Bonus qualificatifs (0/2/4, déjà saisis par équipe) comptés dans le classement préliminaire.
- Bloc « Phase finale » dans le planning (heure, durée) pour l'afficher dans le déroulé.

Non-buts : format « Personnalisé » **[Décidé : reporté]** ; statistiques, radar, page de résultats permanente (module 6) ; saisie de la phase finale par le staff d'atelier (table de marque seulement) **[Proposition]** ; PDF de la phase finale ; cartes coachs en phase finale ; e-mails.

Anti-buts : une rencontre de phase finale qui modifie le classement préliminaire ; un tableau qui avance avec un vainqueur erroné sans trace (toute correction a un motif) ; une correction qui rend incohérent un tour suivant déjà commencé ; une donnée de joueur·se, un motif ou un auteur sur une page publique ; une page publique au-delà de 10 ms de calcul serveur.

## 3. Contraintes

- Celles des modules 4a/4b : Cloudflare 10 ms (calculs dans le navigateur ou en SQL), conventions base (RLS partout, `revoke all` puis `grant`, fonctions `security definer set search_path=''`, erreurs P0001 = code traduit dans `src/lib/tournaments/errors.ts`, journal sans donnée personnelle), logique pure dans `src/domain/`, mobile d'abord, français.
- Migrations ≤ `20261213001100` en production : ne jamais les modifier. Nouvelle migration `20261223001200_finals.sql` ; toute fonction existante à changer est redéfinie dans cette migration (même signature si possible), et la procédure de mise en production est ajoutée à `docs/deploiement.md`.
- Toute lecture PostgREST avec embarquement est ajoutée au garde-fou `tests/e2e/embeds.spec.ts` ; une nouvelle table reliant deux tables déjà liées impose de nommer les relations (cause du bug « Mes tournois » du 2026-12-14).
- Toute colonne ajoutée à `workshops` doit être ajoutée aux droits colonne par colonne (module 4b).

## 4. Approches

**Où vivent les rencontres de phase finale** [Proposition retenue : A]

| | Approche | Compromis |
|---|---|---|
| **A (retenue)** | Tables propres : `final_matches` (catégorie, tour, position dans le tableau, équipes, provenance des places) et `final_periods` (composition et score par période). | Le classement préliminaire, la grille de la table, les délais, forfaits et cartes du module 4a restent intacts ; il faut une saisie, une lecture publique et un signal dédiés. |
| B | Réutiliser `matches` avec une phase `final`. | Chaque requête du module 4a (classement, grille, repos, forfaits de journée, cartes, délais) devrait exclure cette phase ; le modèle de résultat (un score par équipe) ne porte pas les périodes. Écarté. |

**Chronomètre des périodes** [Décidé : la table est maîtresse, jamais de chrono qui tourne seul ; Proposition retenue : A]

| | Approche | Compromis |
|---|---|---|
| **A (retenue)** | Le chrono du module 4b (`live_state`) reçoit un nouveau type de créneau « période de phase finale » : la table lance la période *n* d'une série de rencontres (par défaut : toutes les rencontres prêtes du prochain tour, toutes catégories) ; durée = la plus longue période de la série ; pause, reprise, arrêt identiques. | Un seul chrono par tournoi, comme aujourd'hui ; des rencontres jouées en même temps partagent le même chrono. |
| B | Pas de chrono en phase finale. | Contredit la demande « table maîtresse du chrono ». Écarté. |

## 5. Comportement

### 5.1 Qualification [Décidé : qualification par la table]
- Le bloc « Phase finale » de la table de marque liste les catégories. Une catégorie est **qualifiable** quand elle est « réglée » au sens du module 4a (toutes ses rencontres saisies ou neutralisées, hors ateliers fermés) ; sinon le bouton est inactif avec ce qui manque.
- Si une égalité au classement préliminaire touche la frontière de qualification ou les têtes de série et que le départage aboutit au tirage au sort, la table doit d'abord faire le tirage (mécanisme existant du module 4a).
- « Qualifier » fige les qualifiés et leur rang préliminaire (instantané stocké), puis génère le tableau selon la configuration. Appariements : selon le classement (1–4 / 2–3, 1–8 / 4–5 / 2–7 / 3–6, etc.) ou par tirage au sort (si la configuration dit « tirage » : tirage aléatoire côté serveur, enregistré).
- Nombre de qualifiés borné au nombre d'équipes classées de la catégorie (`qualifiersFor`). Moins de 2 équipes : pas de phase finale pour cette catégorie (classement final = préliminaire).
- Effectif inférieur à celui du format (ex. demi-finales à 3 équipes, quarts à 5–7) : le tableau garde sa forme et les meilleures têtes de série sont exemptées du premier tour, comme le tableau complet ; une rencontre de classement sans adversaire n'est pas créée et l'équipe garde la place correspondante **[Proposition]**.
- Le classement préliminaire et l'état « réglé » sont calculés dans le navigateur de la table (fonctions existantes) et envoyés à la qualification ; le serveur vérifie seulement la cohérence (équipes confirmées ou présentes de la catégorie, sans doublon, nombre attendu) **[Proposition]** : pas de recalcul SQL du classement.
- Catégorie qualifiée : le classement préliminaire est **verrouillé** **[Décidé]**. Sont refusés (code d'erreur dédié, message « Annulez d'abord la qualification de la catégorie ») : saisie tardive et correction d'une rencontre de rotation ou de rupture de la catégorie, forfait de journée d'une de ses équipes, modification de son 11 Story ou de son bonus, nouveau tirage de départage, et fermeture ou réouverture d'un atelier qui a des rencontres dans la catégorie. Les fonctions concernées du module 4a/4b sont redéfinies dans la nouvelle migration.
- « Annuler la qualification » est possible tant qu'aucune période de la catégorie n'a été lancée ni saisie ; elle supprime le tableau. Modifier le format ou les gabarits passe ensuite par la page « Format » puis une nouvelle qualification.
- La page « Format » reste modifiable tant qu'aucune catégorie n'est qualifiée ; une phase finale peut donc être choisie le jour J. Une fois une catégorie qualifiée, la page indique que le format est figé jusqu'à annulation des qualifications.

### 5.2 Formats
- **Finale seule** : 1 contre 2.
- **Demi-finales + finale** : 1–4, 2–3 ; finale entre vainqueurs ; petite finale entre perdants si l'option est cochée.
- **Quarts + demi + finale** : 1–8, 4–5, 2–7, 3–6 (demi-finales croisées : vainqueur 1–8 contre vainqueur 4–5) ; petite finale en option ; matchs de classement 5–8 en option (perdants des quarts : deux rencontres puis 5e/6e et 7e/8e).
- **Tableau complet** : toutes les équipes ; taille du tableau = puissance de 2 supérieure ; les meilleures têtes de série sont exemptées du premier tour (passent automatiquement) ; petite finale en option. Les équipes éliminées avant les demi-finales partagent la place de leur tour (ex. « 5e ex æquo »), départagées entre elles par le classement préliminaire pour l'ordre d'affichage **[Proposition]**.
- **Matchs de classement pour tous** : 1–2, 3–4, 5–6… ; effectif impair : la dernière équipe garde sa place préliminaire sans rencontre.
- **Poule finale** : N qualifiés, chacun rencontre chacun une fois ; points selon le barème « affrontement » du tournoi (victoire/nul/défaite) ; classement de la poule par points puis les critères de départage du tournoi, puis le rang préliminaire.
- **Aucune** : rien à qualifier ; classement final = préliminaire.

### 5.3 Rencontres en périodes
- Une rencontre a 1 à 6 périodes. Chaque période : libellé (activité), atelier/terrain facultatif parmi les ateliers du tournoi (pour le lieu affiché), durée en minutes (1–30), mode de score :
  - **score** : le score saisi (buts, paniers, points) s'ajoute au cumul ;
  - **point au vainqueur** : 1 point au vainqueur de la période (rien en cas d'égalité de période).
- Score de la rencontre = somme des périodes ; vainqueur = cumul le plus élevé.
- Gabarits par tour, éditables par le chargé dans la page « Format » (section « Composition des rencontres ») **[Proposition : emplacement]** :
  - Demi-finales (et quarts, tableau, classement, poule) : 2 périodes de 6 min, « Foot à 5 » / « Foot à 5 », mode score.
  - Finale (et petite finale) : 4 périodes — Panna 3 min (point au vainqueur), Match urbain surprise 3 min (point au vainqueur), Basket 3c3 6 min (score), Foot à 5 6 min (score) **[Proposition : durées des deux dernières]**.
- La composition est copiée dans chaque rencontre à la qualification ; la table peut encore modifier la composition d'une rencontre (libellé, terrain, durée, mode) tant que sa première période n'est pas lancée ni saisie.

### 5.4 Égalité
Selon `finals.tieBreak` du tournoi :
- **Meilleur classement préliminaire** : vainqueur désigné automatiquement.
- **Mort subite / tirs au but** : la table désigne le vainqueur (et peut saisir le score des tirs au but, affiché entre parenthèses) ; ce score ne s'ajoute pas au cumul.
- **Prolongation** : la table ajoute une période de prolongation (durée par défaut 3 min, mode score) ; si l'égalité persiste, elle désigne le vainqueur comme en mort subite.
- En poule finale, l'égalité est un nul (pas de départage par rencontre).

### 5.5 Déroulement et chrono
- Créneau de chrono « période » : la table coche une série de rencontres prêtes (équipes connues, rencontre non terminée ; par défaut toutes les rencontres prêtes du tour le moins avancé de chaque catégorie). Pour chaque rencontre, la période lancée est **sa prochaine période non jouée** (une prolongation ajoutée est simplement sa période suivante) ; durée = la plus longue de ces périodes. Le lancement enregistre les couples (rencontre, indice de période) **[Proposition]**. Pause, reprise, arrêt : règles du module 4b ; l'écran affiche « Fin de la période » à l'échéance, jamais d'enchaînement automatique.
- Le lancement d'une période **ne modifie pas le retard** du jour (pas d'horaire prévu par période) ; `day_index` du créneau = jour du bloc « Phase finale » s'il existe, sinon le jour du planning dont la date est aujourd'hui, sinon le dernier jour. Le bloc « Phase finale » n'est pas requis pour qualifier. Les contraintes de `live_state` sont assouplies pour ce type de créneau (pas d'entrée de planning correspondante) **[Proposition]**.
- Une période se saisit après son lancement (ou sans lancement si la table n'utilise pas le chrono — saisie toujours possible).
- Saisie par la table : score par équipe pour la période (ou vainqueur de la période en mode « point au vainqueur »). Le cumul et le vainqueur provisoire s'affichent. « Terminer la rencontre » valide (après la dernière période) ; en cas d'égalité, la règle 5.4 s'applique avant validation.
- Rencontre terminée : le vainqueur (et le perdant pour petite finale / matchs de classement) est placé automatiquement dans la rencontre suivante.
- Forfait d'une équipe en phase finale : l'adversaire gagne (score affiché « forfait ») ; si les deux sont forfait, la mieux classée au préliminaire avance **[Proposition]**.
- Correction d'une période ou du vainqueur d'une rencontre terminée : motif obligatoire, tracée (même modèle que les corrections du module 4a). Refusée si elle change le vainqueur alors que la rencontre suivante a déjà une période lancée ou saisie (message : corriger d'abord la rencontre suivante ou annuler ses saisies).

### 5.6 Classement final
- Catégorie sans phase finale (ou format « Aucune », ou < 2 équipes) : classement final = préliminaire.
- Avec phase finale terminée : places décidées par la phase finale d'abord (vainqueur 1er, finaliste 2e, petite finale 3e/4e ; sans petite finale, les deux perdants des demi-finales sont « 3e ex æquo » ; etc. selon 5.2), puis les équipes non qualifiées dans l'ordre du classement préliminaire.
- Phase finale en cours : la page classement montre le préliminaire avec la mention « Phase finale en cours » et un lien vers le tableau.
- Le classement final est calculé à la lecture (fonction pure partagée), comme le classement préliminaire.

### 5.7 Pages et écrans
- **Table de marque** : bloc « Phase finale » (qualification, tableau par catégorie, saisie, corrections, lancement des périodes via le chrono du 4b).
- **Page publique** `/t/<slug>/finale` : tableau par catégorie (onglets comme le classement), score cumulé par rencontre et par période, rencontre en cours mise en avant ; rafraîchissement 10 s (comme les autres pages publiques) ; visible dès qu'une catégorie est qualifiée. Lien depuis la page du tournoi et le classement.
- **Écran géant** : nouveau mode « Phase finale » piloté par la table (rencontres en cours : équipes, période, chrono, score cumulé ; sinon le tableau de la catégorie suivante) ; mode « Podium » sur le classement final quand il existe, sinon le préliminaire comme aujourd'hui.
- **Planning** : nouveau type de bloc « Phase finale » (libellé, durée) dans l'assistant de planning ; il apparaît dans le déroulé public et se décale avec le retard ; il ne génère aucune rencontre (le tableau vient de la qualification).
- **Lecture publique** : une RPC anonyme (ou l'extension de `public_results`) renvoie, sans donnée personnelle, les tableaux qualifiés, les rencontres, périodes, scores et vainqueurs ; le signal temps réel du 4b est émis à chaque écriture de phase finale.

### 5.8 Bonus qualificatifs
`teams.bonus_points` (0–100, déjà saisi par le chargé) s'ajoute au total du classement préliminaire de l'équipe (colonne « Bonus » affichée si au moins une équipe en a). Effet aussi sur la qualification.

### 5.9 Droits
- Qualifier, annuler, modifier une composition, saisir, corriger, lancer une période : table de marque et chargé du tournoi (mêmes droits que la saisie du module 4a côté table).
- Gabarits : chargé (page « Format »).
- Lecture publique : anonyme, tournoi non  et planning publié (même condition que le classement).

## 6. Laissé au constructeur
- Découpage exact des tables (`final_matches`, `final_periods`, instantané des qualifiés), noms des RPC et codes d'erreur.
- Représentation de la provenance des places (« vainqueur de la rencontre X »).
- Mise en page du tableau (arbre ou liste par tour) tant qu'elle reste lisible sur téléphone sans défilement horizontal de la page.
- Découpage en tâches.
