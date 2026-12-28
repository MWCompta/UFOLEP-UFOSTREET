# Test de charge des pages publiques (décembre 2026)

Compte rendu de capacité : ce que coûtent les téléphones du public pendant un gros tournoi, comparé aux offres gratuites de Supabase et de Cloudflare. Le test a été fait **sur une base locale** (copie de la structure de production, données de démonstration), jamais sur le site en ligne.

## Ce que fait un téléphone du public

Un téléphone resté sur la page **Classement** d'un tournoi en cours fait, avec la clé anonyme et directement auprès de Supabase :

| Lecture | Quand |
| --- | --- |
| `record_page_view` | une fois, à l'ouverture de la page |
| `public_live` (déroulé, chrono, retards) | toutes les N secondes |
| `public_results` (tous les résultats saisis) | toutes les N secondes |
| `public_finals` (phase finale) | toutes les N secondes |
| `public_finals` (lien « Phase finale » de la barre du tournoi) | toutes les 60 s |
| `public_schedule` (planning publié) | toutes les 60 s |
| `public_gamification` (défis, trophées) | toutes les 60 s |

N est le réglage « Rafraîchissement des pages publiques » (page Paramètres de l'administration, 10 s par défaut, de 3 à 120 s). Les lectures s'arrêtent quand l'onglet est masqué. Elles **ne passent pas par Cloudflare** : seule l'ouverture d'une page (ou le passage d'une page à une autre) est une requête au Worker. La page Classement est la plus chargée ; la page d'accueil du tournoi fait les mêmes lectures, sauf la lecture de `public_finals` toutes les N secondes (le lien « Phase finale », toutes les 60 s, y est aussi).

## Conditions

- Script : `scripts/load/public-readers.ts` (refuse toute adresse autre que 127.0.0.1 / localhost) :

  ```bash
  pnpm exec tsx scripts/load/public-readers.ts --url http://127.0.0.1:54321 --slug <tournoi> --lecteurs 300 --minutes 5 --intervalle 10
  ```

- Base : Supabase local (`supabase start`, toutes les migrations du dépôt), machine de 4 cœurs et 16 Go de mémoire.
- Tournoi de démonstration créé dans la base locale par l'interface (planning généré, publié, tournoi démarré) : **200 équipes** en 4 catégories (60, 60, 40, 40), **100 ateliers** en rotation, **12 tours**, soit **1 200 rencontres**, toutes saisies (situation de fin de journée, la plus lourde).
- **300 lecteurs simultanés**, ouvertures réparties sur le premier intervalle, **5 minutes**, à 10 s puis à 30 s.
- Tailles mesurées des réponses pour ce tournoi :

| Lecture | Non compressée | Compressée (gzip) |
| --- | --- | --- |
| `public_results` (1 200 résultats) | 803 Ko | 117 Ko |
| `public_schedule` | 897 Ko | 118 Ko |
| `public_gamification` | 18 Ko | 7 Ko |
| `public_live` | 0,4 Ko | 0,3 Ko |
| `public_finals` | 0,1 Ko | 0,1 Ko |

La base locale ne compresse pas ses réponses ; la colonne « compressée » est la taille de la même réponse en gzip, telle qu'un navigateur la reçoit d'un serveur qui compresse. Les deux colonnes encadrent le volume réel.

## Mesures

Ces deux essais ont été faits avant l'ajout au script de la lecture du lien « Phase finale » (une requête de 0,1 Ko par téléphone toutes les 60 s, soit 1 500 requêtes de plus en 5 minutes et moins de 1 Mo). Les projections ci-dessous l'ajoutent par calcul, à partir de la taille mesurée de la réponse.

| Rafraîchissement | Requêtes en 5 min | Erreurs | Reçu (non compressé) | Reçu (gzip) | Temps de réponse médian | 95e centile | `public_results` : médiane / 95e centile |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 10 s | 30 300 | 0 | 8,6 Go | 1,17 Go | 7 ms | 72 ms | 62 ms / 86 ms |
| 30 s | 12 300 | 0 | 3,8 Go | 0,51 Go | 7 ms | 63 ms | 61 ms / 68 ms |

Aucune erreur pendant les deux essais. La machine locale est plus puissante que la plus petite machine de l'offre gratuite de Supabase : la tenue des temps de réponse en production reste à suivre dans le tableau de bord Supabase lors du premier gros tournoi.

## Projection pour un tournoi réel

Volume renvoyé par Supabase pour **300 téléphones restés sur le classement** (200 équipes, 1 200 rencontres). « Fin de journée » : tous les résultats saisis ; « moyenne de la journée » : les résultats arrivent au fil des tours, la réponse `public_results` fait en moyenne la moitié de sa taille finale.

| Rafraîchissement | Requêtes Supabase par heure | Données par heure, fin de journée (gzip / non compressé) | Données par heure, moyenne de la journée (gzip) | Journée de 6 h (gzip, moyenne) | 5 Go atteints après (gzip : fin de journée / moyenne) |
| --- | --- | --- | --- | --- | --- |
| 10 s | 382 000 | 14 Go / 103 Go | 8 Go | ≈ 49 Go | 21 min / 37 min |
| 30 s | 166 000 | 6 Go / 45 Go | 4 Go | ≈ 25 Go | 49 min / 1 h 13 |
| 120 s (maximum du réglage) | ≈ 81 000 | ≈ 3,3 Go (gzip) | ≈ 2,8 Go | ≈ 17 Go | 1 h 30 / 1 h 50 |

Par téléphone et par heure (fin de journée, gzip) : environ 47 Mo à 10 s, 20 Mo à 30 s. À 120 s, la relecture du planning toutes les 60 s représente à elle seule les deux tiers du volume.

Le volume suit la taille du tournoi : environ 100 octets compressés par rencontre saisie pour `public_results`, autant par rencontre planifiée pour `public_schedule`. Pour un tournoi comme Lunéville 2026 (16 équipes, 96 rencontres) et 100 téléphones à 10 s pendant 6 h, l'estimation est d'environ 1,5 à 2,5 Go pour la journée, et environ deux fois moins à 30 s (estimation par proportionnalité, non mesurée).

### Comparaison avec les offres gratuites

- **Supabase** : 5 Go de données sortantes par mois, sans limite sur le nombre de requêtes. Un tournoi de 200 équipes suivi par 300 téléphones dépasse ce volume **bien avant la fin de la journée**, quel que soit le réglage : après 20 à 40 minutes à 10 s, 50 minutes à 1 h 15 à 30 s, 1 h 30 à 1 h 50 à 120 s. Une journée de 6 h représente 17 à 49 Go. Un petit tournoi (16 équipes, 100 téléphones) tient dans le mois à 30 s.
- **Cloudflare** : 100 000 requêtes au Worker par jour. Les lectures en direct ne passent pas par Cloudflare ; seules les ouvertures de page comptent. 300 téléphones qui ouvrent chacun une dizaine de pages font environ 3 000 requêtes : **largement dans l'offre gratuite**.

## Conclusion

- **Requêtes Cloudflare (A-13, volume)** : tient, avec une large marge. Le temps de calcul par page sur Cloudflare (10 ms dans l'offre gratuite) ne se mesure pas en local : il se lit dans le tableau de bord Cloudflare (Workers & Pages, métriques du Worker) lors d'un essai sur le site avec un gros tournoi.
- **Données Supabase (A-14)** : pour un tournoi de 200 équipes et 300 téléphones, **ne tient pas** sur l'offre gratuite, à aucune fréquence de rafraîchissement réglable. Ce qui tient :
  - un petit tournoi (une vingtaine d'équipes, une centaine de téléphones), rafraîchissement à 30 s ;
  - pour un gros tournoi : l'offre payante de Supabase (250 Go de données sortantes par mois incluses) le mois du tournoi, ou des lectures publiques qui ne renvoient que ce qui a changé.
- **Réglage du jour J** : 30 s pour un gros tournoi (le volume est divisé par plus de deux par rapport à 10 s, et un résultat apparaît en moins de 30 s). Suivre la consommation dans le tableau de bord Supabase (Usage) après le premier gros tournoi.
- La base a répondu sans erreur à 300 lecteurs pendant tout le test.
