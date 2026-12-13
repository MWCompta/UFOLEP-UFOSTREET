# Module 4a — Jour J : saisie des résultats, table de marque, classement en direct

Date : 2026-12-10. Spécification générale : `2026-11-30-plateforme-tournois-ufostreet-design.md` (§ Module 4, § 14 « Cartes coachs », § 11). Module 3 : `2026-12-03-module-3-rotations-pdf-design.md`.

Mentions : **[Décidé]** = validé par le porteur ; **[Proposition]** = choix du concepteur, modifiable par le constructeur sans changer ce qui est livré.

## 1. Intention

Le jour J, les résultats doivent être saisis en quelques touches sur l'atelier, compter tout de suite et produire un classement par catégorie que tout le monde (équipes, public, table de marque) suit sur téléphone. La table de marque garde la main : elle voit ce qui manque, saisit à la place d'un atelier, corrige avec un motif tracé.

Succès : sur un tournoi de 16 équipes × 8 ateliers × 12 tours, chaque rencontre se saisit en moins de 15 s ; le classement public est à jour moins de 10 s après la saisie ; aucun résultat ne se perd ni ne se double ; toute correction est tracée.

## 2. Découpage [Décidé]

- **4a (ce document)** : saisie, table de marque, classement en direct, forfaits, 11 Story, cartes coachs, repos.
- **4b (plus tard)** : écran présentateur, chronomètre de rotation, décalage des horaires en cas de retard, atelier fermé.

## 3. Buts, non-buts, anti-buts

Buts : saisie mobile par atelier selon le barème ; table de marque ; classement en direct public ; forfait rencontre et journée ; cartes coachs ; 11 Story ; points de repos.

Non-buts : écran présentateur, chrono, retard, atelier fermé (4b) ; phase finale (module 5) ; statistiques (module 6) ; saisie hors ligne.

Anti-buts : un score compté deux fois ou perdu sur une connexion instable ; une correction sans trace ; une donnée de joueur·se dans les pages publiques ; une page publique qui dépasse 10 ms de calcul serveur (Cloudflare gratuit) ; une logique de barème recopiée en double.

## 4. Contraintes

- Cloudflare Workers gratuit : 10 ms de calcul par requête. Les ~100 téléphones et l'écran lisent les résultats **directement dans Supabase** (RPC publique, sans passer par le serveur du site), toutes les 10 s.
- Migrations ≤ `20261209000950` en production : ne jamais les modifier.
- Conventions base : RLS partout, droits explicites, fonctions `security definer set search_path = ''`, erreurs `P0001` message = code traduit dans `src/lib/tournaments/errors.ts`, audit sans donnée personnelle.
- Logique métier (barème, classement) isolée dans `src/domain/`, pure, testée exhaustivement (spécification générale § 12).
- Mobile d'abord, interface en français, gros boutons utilisables en extérieur.

## 5. Approche retenue [Décidé : A]

| | Approche | Compromis |
|---|---|---|
| **A (retenue)** | Score saisi → action serveur du site : vérifie droits / délai / carte, **calcule les points avec `src/domain/scoring`**, enregistre score + points via RPC. Classement calculé **dans le navigateur** par une fonction pure à partir des résultats lus directement dans Supabase toutes les 10 s. | Une seule logique métier testée ; quelques ms par saisie ; lecture publique hors serveur du site. Chaque téléphone recalcule le classement (léger pour 40 équipes). |
| B | Points et classement calculés en SQL. | Logique des barèmes en double (TS + SQL), plus dure à tester et à porter. |
| C | Temps réel Supabase au lieu de relire toutes les 10 s. | Limite de connexions de l'offre gratuite ; écarté pour 4a, envisageable pour l'écran géant en 4b. |

La base revérifie ce qu'elle peut sans dupliquer le barème : droits, appartenance des équipes à la rencontre, délai de correction, unicité des cartes, cohérence (points ≥ 0, une ligne par équipe). Elle ne recalcule pas les points.

## 6. Comportement

### 6.1 Qui saisit [Décidé en principe ; défaut = Proposition]

Réglage du chargé (onglet Format ou Staff) : « table de marque seule » ou « animateur·rices + table » (défaut). Rôles existants : `scorer` (ses ateliers, `staff_tokens.workshop_ids`), `scorekeeper` (table), `full` (tout), chargé et architecte (tout). `reception` ne saisit pas.

### 6.2 Écran de saisie (animateur·rice, téléphone)

Ouvre sur ses ateliers, la rencontre du tour en cours en tête (selon l'heure, Europe/Paris, d'après le planning publié), tours précédents accessibles. Saisie selon le barème de l'atelier (`workshops.rule`) :

| Barème | Saisie | Résultat |
|---|---|---|
| `versus` (duel) | score chiffré de chaque équipe (+ / −, saisie directe) **[Décidé : score chiffré]** | V/N/D déduits du score ; `tieCountsAsWin` respecté |
| `cooperation` | Réussi / Échoué par équipe | |
| `winners` | cocher la ou les équipes gagnantes | `tieCountsAsWin` respecté |
| `ranking` | ordre d'arrivée (places) ; ex æquo permis | points par place, `others` au-delà |
| `contract` | Rempli / Non rempli par équipe | |

Points de classement affichés avant « Valider ». Boutons « Forfait… » et « Carte coach… » (si activées).

```
Tour 3 · 10:06 – 10:18 · Basket 3c3
n° 4 Ours        [ − ]  7  [ + ]
n° 9 Loups       [ − ]  5  [ + ]
→ Ours 4 pts · Loups 2 pts
[ Valider ]    Forfait…   Carte coach…
```

### 6.3 Validation et correction [Décidé]

- Un résultat validé **compte immédiatement** au classement.
- L'animateur·rice peut corriger son résultat **jusqu'au début du tour suivant** (heure du planning publié ; pour le dernier tour du jour, jusqu'à la fin de ce tour + 15 min **[Proposition]**). Ensuite, seule la table (ou le chargé) corrige, **motif obligatoire**, tracé (qui, quand, avant/après, motif).
- Première saisie d'une rencontre : `matches.result_locked = true` (le planning n'est plus remplaçable, comportement prévu au module 3).
- Double envoi (réseau instable) : la saisie est idempotente (même rencontre, même contenu → pas de doublon ; contenu différent dans le délai → correction).

### 6.4 Table de marque

Vue du tour en cours puis de tous les tours : grille ateliers × tours, état saisi ✓ / manquant / forfait / corrigé ; filtre par catégorie. Saisie de n'importe quelle rencontre, correction avec motif, historique des corrections d'une rencontre. Déclaration de forfait de journée, tirage au sort de départage, 11 Story, cartes restantes par équipe.

### 6.5 Classement en direct

- Par catégorie : total des points de classement de toutes les rencontres (rotation, ruptures, 11 Story) + points de repos.
- Départage selon `settings.tieBreakers` (ordre choisi par le chargé, existant ; défaut points → différence → marqués → tirage). Différence et marqués = duels `versus` à score chiffré seulement. `wins` = victoires (duels et `winners`). `head_to_head`, `classic_points` : à appliquer d'après les rencontres saisies. `draw` : ordre fixé par la table de marque (tirage au sort enregistré) ; tant qu'il n'est pas fait, les équipes restent à égalité (même rang affiché).
- Colonnes publiques : rang, n° et nom d'équipe, points, rencontres jouées, V/N/D, différence. Aucune donnée de joueur·se.
- Pages publiques : `/t/<slug>/classement` (nouvelle, onglets par catégorie) ; derniers résultats sur les pages d'équipe et d'atelier existantes. Rafraîchissement 10 s dans le navigateur, lecture directe d'une RPC publique ; visibles quand le tournoi n'est pas brouillon et que le planning est publié.

### 6.6 Repos [Décidé]

Une équipe au repos sur un tour de rotation reçoit **les points d'une victoire du barème duel par défaut** (`UFOSTREET_DEFAULT_RULES.versus.win`, soit 4 pts) **[Proposition sur la source exacte des points]**, acquis quand le tour de repos est passé (heure du planning). Le repos ne compte ni en V/N/D, ni en différence, ni en marqués. Repos pendant une rupture (équipe sans rencontre) : aucun point.

### 6.7 Forfait

- **Rencontre** : bouton « Forfait » sur une équipe. L'adversaire : victoire (points de victoire du barème) avec score par défaut **3‑0** pour un duel **[Proposition, réglable par le chargé]** ; l'équipe forfait : `settings.forfeitPoints` (existant, défaut 0). Barèmes non duel : l'adversaire reçoit les points de réussite / 1re place.
- **Journée** : la table déclare l'équipe forfait (statut d'équipe `forfeit`, existant) ; toutes ses rencontres non saisies sont marquées forfait en une fois ; ses adversaires reçoivent la victoire. Une équipe forfait ne reçoit plus de points de repos.

### 6.8 Cartes coachs [Décidé, § 14 spécification générale]

Si `settings.coachCards` : chaque équipe a une carte de chaque type pour la journée, jouée au début d'une rencontre et notée à la saisie.
- **Duel des coachs** **[Décidé]** : l'animateur·rice inclut lui-même le point de départ dans le score saisi (il est marqué au tableau de l'atelier). L'outil note la carte (équipe qui l'a jouée) et l'équipe gagnante du duel, pour la trace et l'affichage, **sans modifier le score**.
- **Double point** : points de classement de la rencontre doublés **si l'équipe gagne** (sans effet sur nul ou défaite).
- **CHEH −1** : carte notée, sans effet de calcul.
Une carte déjà jouée n'est plus proposée ; la base refuse une deuxième utilisation. Annuler une carte = correction (dans le délai ou par la table avec motif).

### 6.9 11 Story

Si `settings.storyChallenge` : la table coche « contrat rempli » par équipe avant l'heure limite (fin du bloc 11 Story du déroulé, ou fin de journée s'il est « en parallèle » **[Proposition]**) ; points selon le barème `contract` de l'atelier 11 Story s'il existe, sinon `UFOSTREET_DEFAULT_RULES.contract`.

### 6.10 Ruptures

Saisies comme la rotation selon leur format (module 3) : `duels` → score par équipe ; `together` / `passages` → classement ou gagnant·es selon le barème de l'atelier ; `free` → la table crée et saisit les résultats directement (rencontres créées à la volée).

### 6.11 Statut du tournoi

Saisie possible quand le planning est publié et le tournoi `in_progress` **[Proposition]** ; un bouton du chargé « Démarrer le tournoi » le fait passer en `in_progress` (transition existante) ; `finished` → lecture seule.

### 6.12 Précisions (choix du concepteur après relecture) [Proposition]

1. **« Victoire »** (carte Double point, critère `wins`, V/N/D) : `versus` → score supérieur (ou égalité si `tieCountsAsWin`) ; `cooperation` → réussi ; `contract` → rempli ; `winners` → coché gagnant·e (égalité comptée si `tieCountsAsWin`) ; `ranking` → 1re place (ex æquo compris). Le nul n'existe qu'en `versus` (et `winners` sans `tieCountsAsWin` quand personne n'est coché n'est pas un nul : toutes « autres »).
2. **Forfait dans une rencontre à plus de deux équipes ou hors duel** : l'équipe forfait reçoit `settings.forfeitPoints` ; les équipes présentes sont saisies normalement sur leur propre performance (`cooperation`, `contract` : chacune sa réussite ; `ranking`, `winners`, trio, `together`, `passages` : classées entre elles). Seul le duel `versus` à deux équipes donne la victoire automatique à l'adversaire. Double forfait : les deux reçoivent `forfeitPoints`, aucun score.
3. **Score de forfait** : nouveau réglage du tournoi `forfeitScore` (défaut 3, 0..50), affiché dans l'onglet Format à côté de `forfeitPoints` ; le 3‑0 compte dans la différence et les marqués.
4. **`classic_points`** : points obtenus dans les ateliers dont l'activité est de la famille « Classique », en rotation seulement. **`head_to_head`** : mini-classement des seules rencontres entre les équipes à égalité (tous barèmes, points de classement) ; ignoré si elles ne se sont pas toutes rencontrées.
5. **Repos** : tour de rotation où une équipe confirmée/présente de la catégorie n'a aucune rencontre alors que sa catégorie joue ce jour-là et que la catégorie a au moins une rencontre à ce tour. Plusieurs équipes au repos au même tour : chacune reçoit les points. Une équipe ajoutée après publication (absente du planning) : aucun point de repos. Forfait de journée : les points de repos déjà acquis restent, plus aucun ensuite. La RPC publique expose les tours de repos (équipe, tour, heure de fin) pour que le navigateur les compte.
6. **Délais de correction** : rotation → début du tour suivant du même jour ; dernier tour de chaque jour → fin du tour + 15 min ; rupture → fin du bloc + 15 min ; 11 Story → heure limite (§ 6.9). Les `scorer` saisissent les ruptures dont l'atelier figure dans leur liste ; le 11 Story est saisi par la table seule.
7. **Forfait de journée** : l'action de la table « Déclarer forfait pour la journée » passe l'équipe en `forfeit` et marque forfait ses rencontres **non saisies dont l'heure de début n'est pas passée** ; les rencontres déjà saisies ou en cours restent à saisir par la table. Le marquage `forfeit` existant de l'accueil (`mark_forfeit`) déclenche le même traitement (fonction redéfinie dans la nouvelle migration).
8. **11 Story** : stocké à part (résultat par équipe et par tournoi/jour), pas comme une rencontre ; compte dans les points, pas dans les rencontres jouées ni en V/N/D.
9. **Saisies simultanées** : chaque enregistrement porte la version lue ; une saisie fondée sur une version dépassée est refusée (« Résultat modifié entre-temps ») et l'écran affiche le résultat actuel à vérifier.
10. **Équipes au classement** : toutes les équipes confirmées ou présentes de la catégorie, plus les équipes forfait (mention « forfait », classées selon leurs points comme les autres) ; pas les équipes retirées ni en liste d'attente.

## 7. Données [Proposition, structure au constructeur]

- Résultat par équipe d'une rencontre : score (duel), réussite, place, gagnant·e, forfait, carte jouée, points de classement calculés ; qui/quand.
- Journal des corrections (avant/après, motif, auteur) ; journal d'audit sans donnée personnelle.
- Ordre de tirage au sort par catégorie.
- RPC publique de lecture (anon) : résultats par rencontre (numéros/noms d'équipes, scores, points), sans auteur ni motif.

## 8. Ce qui reste au constructeur

Structure exacte des tables et RPC, découpage en tâches, composants d'interface, gestion d'erreur réseau à l'écran, emplacement du réglage « qui saisit ».
