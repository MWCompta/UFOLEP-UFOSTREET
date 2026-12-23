# Recalcul de la suite du planning

Date : 2026-12-23. Spécification générale : `2026-11-30-plateforme-tournois-ufostreet-design.md`. S'appuie sur le module 3 (assistant et génération du planning, publication), le module 4a (résultats, verrou `result_locked`, classement et repos), le module 4b (chrono, créneaux lancés `live_state.launched`) et le module 5 (verrou des catégories qualifiées).

Mentions : **[Décidé]** = validé par le porteur ; **[Proposition]** = choix du concepteur, modifiable par le constructeur sans changer ce qui est livré.

## 1. Intention

Le jour J, la liste des équipes change : une équipe s'inscrit sur place, une autre ne vient pas ou abandonne en cours de journée. Aujourd'hui, l'opérateur peut refaire tout le planning tant qu'aucun résultat n'est saisi ; dès le premier résultat, c'est refusé pour tout le tournoi. L'équipe arrivée tard ne joue alors aucune rencontre et ne peut pas être classée, et une équipe partie continue d'occuper des rencontres.

« Recalculer la suite du planning » garde tout ce qui a commencé et recalcule les tours restants avec la liste d'équipes à jour, avant comme pendant le tournoi **[Décidé]**.

Succès : une équipe inscrite sur place au tour 4 d'un tournoi de 8 tours joue les tours 5 à 8, apparaît au classement de sa catégorie avec les seuls points de ces tours, et peut être qualifiée pour la phase finale. Une équipe déclarée forfait au tour 3 disparaît des tours suivants, sans laisser d'adversaire seul. L'opération prend moins d'une minute à l'opérateur, aperçu compris.

## 2. Buts, non-buts, anti-buts

Buts :
- Recalculer les tours pas encore commencés pour toutes les équipes confirmées ou présentes **[Décidé : on recalcule toute la suite, option A]**. Les équipes ajoutées entrent dans le calcul, et les équipes forfait en sortent **[Décidé]**.
- Même geste avant le tournoi (rien n'est figé : le résultat équivaut à une génération complète) et pendant **[Décidé]**.
- L'équipe arrivée tard garde son handicap : aucun point pour les tours qu'elle n'a pas joués. Le handicap est signalé au clic **[Décidé]**.
- Un aperçu avant publication, retouchable à la main comme aujourd'hui.
- Un rappel visible quand la liste des équipes a changé depuis la publication.

Non-buts :
- Rencontres entre catégories (module « intercatégories », à venir) : une équipe seule dans sa catégorie reste sans adversaire, et l'avertissement le signale.
- Modifier le nombre de tours, les pauses, les blocs ou les horaires. Seule exception : les ateliers fermés dans la journée sont retirés des tours recalculés (§ 5.3).
- Recalculer une phase finale.
- Prévenir les équipes par e-mail ou SMS.

Anti-buts :
- Réécrire un tour commencé ou une rencontre dont le résultat est saisi.
- Donner des points de repos à une équipe pour des tours où elle n'était pas encore là.
- Toucher une catégorie qualifiée pour la phase finale.
- Publier sans aperçu.
- Effectuer le calcul côté serveur.

## 3. Contraintes

- Cloudflare Workers : 10 ms de calcul par requête. La génération reste dans le Web Worker du navigateur (`src/components/schedule/generate.worker.ts`, `src/lib/schedule/generate.ts`).
- Migrations déjà en production jamais modifiées. Nouvelle migration `supabase/migrations/2026122xxx_schedule_rest.sql`.
- Conventions de la base : RLS partout ; `revoke all` puis `grant` explicite ; fonctions `security definer set search_path = ''` ; erreurs P0001 dont le message est un code traduit dans `src/lib/tournaments/errors.ts` ; journal d'audit sans donnée personnelle.
- Mobile d'abord pour le bandeau et le rappel. L'aperçu du planning garde la présentation actuelle.

## 4. Approches

- **A. Recalcul complet de la suite (retenue)** **[Décidé]**. Les tours restants sont recalculés pour toutes les équipes, en tenant compte du passé. Le planning reste équilibré ; en contrepartie, le programme des autres équipes change à partir du premier tour recalculé, et il faut les prévenir.
- **B. Insertion dans les trous** (écartée). Seule la nouvelle équipe est placée dans les ateliers libres ou les repos. Les autres équipes gardent leur programme, mais la nouvelle a un parcours déséquilibré, et une équipe partie laisse des adversaires seuls.
- **Calcul sur le serveur** (écarté). Impossible avec la limite de 10 ms.
- **Lever le verrou et tout regénérer** (écarté). Cela réécrirait des tours joués.

## 5. Comportement

### 5.1 Ce qui est figé

Le **premier tour recalculé** F est le plus petit numéro de tour de rotation tel que ni lui ni aucun tour suivant :
- n'a été lancé au chrono (créneau de rotation de ce tour dans `live_state.launched`, tous jours confondus) ;
- n'a de rencontre avec un résultat saisi (`matches.result_locked`) ;
- n'a de rencontre déclarée forfait d'avance qui soit déjà passée en résultat.

Tous les tours avant F sont figés, et leurs rencontres restent identiques (mêmes identifiants).

Un bloc de rupture est figé s'il a été lancé au chrono ou si l'une de ses rencontres a un résultat saisi. Sinon, ses rencontres sont reconstruites avec les équipes du calcul, même s'il est placé juste avant F **[Proposition]**. Une équipe arrivée pendant le tour 4 joue donc la rupture placée après ce tour, si elle n'a pas encore commencé.

Les blocs au format « libre » gardent leurs rencontres, puisque c'est la table qui les crée (`create_free_match`) **[Proposition]**.

Un tour lancé puis arrêté reste figé **[Proposition]** : le chrono dit qu'il a commencé.

Si aucun tour n'est figé (F = 1), le recalcul équivaut à une génération complète avec les réglages enregistrés.

Si tous les tours sont figés, le bouton est désactivé avec « Tous les tours ont commencé : rien à recalculer ».

### 5.2 Équipes prises en compte

- **Équipes du calcul :** les équipes confirmées ou présentes de chaque catégorie.
- **Équipes forfait :** absentes du calcul. Elles gardent leurs rencontres figées et leurs résultats, et restent classées selon les règles actuelles du forfait (`computeStandings`).
- **Équipes en attente, liste d'attente ou refusées :** ignorées, comme aujourd'hui.
- **Exception, catégorie qualifiée** (module 5) : ses équipes et ses rencontres ne changent pas. Si la liste de ses équipes a changé, l'avertissement l'indique et la catégorie est laissée telle quelle.

### 5.3 Calcul

Le générateur reçoit, en plus de l'entrée actuelle, le passé figé de chaque équipe :
- adversaires déjà rencontrés ;
- ateliers déjà visités et nombre de passages ;
- nombre de repos.

Il ne place que les tours F et suivants. Ses critères restent les mêmes et sont évalués sur la journée entière, passé compris :
1. ateliers non visités ;
2. écart de passages ;
3. adversaires à éviter ;
4. adversaires répétés ;
5. écart de repos.

Une équipe arrivée tard ne peut pas visiter tous les ateliers : le coût minimal atteignable en tient compte, pour que la recherche ne s'acharne pas sur l'impossible. Ce calcul est laissé au constructeur.

Les ateliers fermés dans la journée (`workshops.closed_at`) ne reçoivent aucune rencontre dans les tours recalculés **[Proposition]**. Une rencontre placée sur un atelier fermé serait neutralisée au classement : les équipes perdraient ce tour.

Les ruptures des blocs non figés sont reconstruites avec les équipes du calcul (`buildRuptureMatches`).

Le mode impair (repos ou rencontre à trois), la graine, les jours, les blocs et la durée des tours sont ceux du planning enregistré. La graine reste la même, donc un même passé et une même liste d'équipes donnent toujours le même résultat.

### 5.4 Handicap et repos

Un tour joué avant l'arrivée d'une équipe ne lui rapporte aucun point, pas même un repos **[Décidé : elle part avec un handicap]**.

Aujourd'hui, `restSlots` donne des points de repos à toute équipe du planning qui n'a pas de rencontre à un tour où sa catégorie joue. Le planning publié doit donc retenir, pour chaque équipe ajoutée, son **premier tour** (`fromRound`), et `restSlots` ne compte un repos qu'à partir de ce tour. Une équipe présente au départ n'a pas de `fromRound`.

Une équipe forfait n'a de rencontre dans aucun tour recalculé. Les règles actuelles du forfait s'appliquent : elle ne reçoit pas de repos pour ces tours.

### 5.5 Écrans

**Page Planning (chargé)**

Un bandeau apparaît quand la liste des équipes du calcul diffère de celle du planning enregistré :

```
La liste des équipes a changé depuis le planning : 1 équipe ajoutée, 2 forfaits.
[Recalculer la suite du planning]
```

Au clic, une fenêtre de confirmation s'ouvre :

```
Recalculer la suite du planning
Les tours 5 à 8 vont changer pour toutes les équipes : prévenez-les (écran, annonce).
Équipes ajoutées :
  n° 23 Les Loups (11-14 ans) : jouera 4 tours sur 8, part avec un handicap au classement.
Équipes retirées des tours suivants :
  n° 7 Les Aigles (15-17 ans) : forfait.
⚠ n° 31 Les Lynx est seule dans sa catégorie : aucune rencontre possible.
⚠ La catégorie 11-14 ans est qualifiée pour la phase finale : elle ne change pas.
[Annuler]  [Recalculer]
```

Le calcul tourne dans le Web Worker, avec la même barre de progression que la génération actuelle. Le résultat s'affiche dans le déroulé éditable habituel, où les tours figés ne sont pas modifiables **[Proposition]**. Les rapports de qualité et de capacité actuels s'affichent comme d'habitude.

**Pendant le tournoi** (au moins un tour figé), « Valider et publier » enregistre et publie en une seule opération, une fois l'aperçu vérifié et retouché **[Proposition]**. La saisie des résultats et le chrono exigent un planning publié (`_results_open`). Enregistrer sans publier bloquerait donc la table de marque, y compris pour le tour en cours.

**Avant le tournoi** (rien de figé), on enregistre puis on publie comme aujourd'hui.

L'écran géant, les pages publiques, la table et les fiches d'atelier suivent la publication.

Le bouton reste disponible sans bandeau, sous « Plus d'actions », pour relancer le calcul à volonté **[Proposition]**.

**Page staff (inscription sur place, forfait)**

Après une inscription sur place ou un passage en forfait, un rappel s'affiche : « Le planning doit être recalculé : prévenez le ou la chargé·e du tournoi ». Pour un chargé, il s'accompagne d'un lien vers la page Planning **[Proposition]**.

### 5.6 Enregistrement

Nouvelle fonction de la base, `save_schedule_rest(p_tournament_id, p_expected_revision, p_from_round, p_payload, p_snapshot)`, sur le modèle de `save_schedule`. Droits : le chargé du tournoi. Elle travaille sous le verrou du tournoi et dans cet ordre :

1. **Révision :** `p_expected_revision` doit égaler la révision courante, sinon `SCHEDULE_STALE`.
2. **Recalcul de F côté serveur** (règle § 5.1) : `p_from_round` doit être ≥ au F serveur, sinon `SCHEDULE_ROUND_STARTED`. Cela couvre un tour qui démarre ou un résultat saisi entre le calcul et l'enregistrement.
3. **Tours figés :** aucune rencontre d'un tour < `p_from_round`, ni rupture figée, n'est fournie, supprimée ou modifiée.
4. **Équipes et ateliers :** les rencontres fournies ne contiennent que des équipes confirmées ou présentes du tournoi, dans leur catégorie, et aucun atelier fermé. Aucune catégorie qualifiée n'est touchée (`CATEGORY_QUALIFIED`).
5. **Écriture :** suppression des rencontres des tours ≥ `p_from_round` et des ruptures non figées et générées, insertion des nouvelles, enregistrement de `fromRound` pour les équipes ajoutées, `revision + 1`. Pendant le tournoi, l'instantané publié fourni par le navigateur (`p_snapshot`) est enregistré dans la même transaction, avec les mêmes contrôles que `publish_schedule`. Le statut reste `published`, si bien que la table n'est jamais bloquée. Avant le tournoi, `p_snapshot` est nul et le statut passe à `draft`.
6. **Journal :** entrée `schedule.rest_saved`, avec des identifiants et des compteurs seulement.

Les forfaits déclarés d'avance (`match_forfeits`) sur des rencontres supprimées disparaissent avec elles. L'avertissement les liste s'il y en a **[Proposition]**.

La publication reste `publish_schedule`. L'instantané publié porte `fromRound` pour les équipes concernées.

### 5.7 Codes d'erreur

Nouveaux codes, à traduire dans `errors.ts` :
- `SCHEDULE_ROUND_STARTED` : « Un tour a commencé pendant le calcul : relancez le recalcul. »
- `SCHEDULE_NOTHING_TO_RECALCULATE` : « Tous les tours ont commencé : rien à recalculer. »

Codes existants réutilisés : `SCHEDULE_STALE`, `CATEGORY_QUALIFIED`, `FORBIDDEN`.

### 5.8 Droits

Recalculer, enregistrer et publier sont réservés au chargé du tournoi (même règle que `save_schedule`). Le staff ne voit que le rappel.

## 6. Laissé au constructeur

- Comment le générateur intègre le passé (état initial de la recherche, coût minimal atteignable avec arrivée tardive) et sa forme exacte d'entrée.
- La forme de `fromRound` dans l'instantané et dans la base (colonne ou JSON), à condition que `restSlots` la lise.
- La présentation des tours figés dans le déroulé éditable.
- Les retouches manuelles après un recalcul passent par `save_schedule_rest`, car `save_schedule` refuse dès qu'un résultat existe.
- Le texte exact des messages, dans l'esprit du § 5.5.
