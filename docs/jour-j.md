# Fiche jour J

Une page à imprimer et à garder sous la main le jour du tournoi. Elle est reprise dans l'aide du site (page Aide, section « Le jour J »).

## La semaine d'avant

- **Ouvrir le site et l'espace** au moins une fois (connexion à « Mon espace »). La base de données gratuite (Supabase) se met en pause après une semaine sans visite : le site ne répond plus jusqu'à sa relance (voir [Relancer un projet Supabase en pause](deploiement.md#relancer-un-projet-supabase-en-pause)).
- **Vérifier les accès staff** dans l'onglet Staff : chaque bénévole a son accès, avec le bon rôle, ses ateliers et une expiration après le tournoi.
- **Vérifier le planning** dans l'onglet Planning : la version publiée est à jour.

## La veille

- **Imprimer** depuis l'onglet Planning, rubrique « Documents », version publiée :
  - « Toutes les fiches d'atelier » (avec les cases de score) : une par atelier ;
  - « Toutes les feuilles d'équipe » ;
  - le « Planning global » ;
  - la « Planche de QR à imprimer ».
- **Ouvrir chaque lien staff** sur le téléphone qui servira le jour J (« Afficher le lien et le QR », onglet Staff), dans un navigateur où personne n'est connecté à un compte.
- **Lancer une sauvegarde manuelle** : lancer le workflow « Sauvegarde » depuis l'onglet Actions de GitHub.
- **Régler le rafraîchissement des pages publiques** (administration, page Paramètres, « Rafraîchissement des pages publiques ») : 30 secondes pour un gros tournoi (voir [le compte rendu du test de charge](test-de-charge.md)).

## Le matin

- Ouvrir la **table de marque** (bouton « Table de marque ») et l'**écran géant** sur l'ordinateur relié à l'écran, puis la page publique du tournoi sur un téléphone.
- **Démarrer le tournoi** (« Démarrer le tournoi », onglet Planning) avant le premier tour : la saisie des résultats reste fermée jusque-là.
- Donner à chaque animateur·rice sa **fiche d'atelier imprimée**, même si tout fonctionne : c'est la solution de secours.
- **Ne fusionner aucun changement** dans le dépôt le jour du tournoi : chaque fusion remet le site en ligne. Les mises à jour attendent le lendemain.

## En cas de panne

- **Le réseau ou le site ne répond plus : continuer sur papier.** Les animateur·rices notent chaque score sur leur fiche d'atelier ; le tournoi suit le planning imprimé et le chrono de la table de marque (ou une montre).
- Une saisie faite sans réseau **reste à l'écran** : réessayer quand le réseau revient, elle n'est enregistrée qu'une fois.
- **Au retour du réseau, la table de marque ressaisit** les scores des fiches papier. Passé le délai de correction, elle les saisit avec un motif (par exemple « panne de réseau »).
- **Savoir si la panne vient d'un service** :
  - base de données : <https://status.supabase.com>, et le tableau de bord du projet Supabase (projet en pause ?) ;
  - site : <https://www.cloudflarestatus.com>, et le tableau de bord Cloudflare (Workers & Pages, journaux du Worker).
- Si le projet Supabase est en pause : le relancer (voir [deploiement.md](deploiement.md#relancer-un-projet-supabase-en-pause)), puis recharger les pages.
