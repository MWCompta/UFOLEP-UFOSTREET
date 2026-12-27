# Comment le site est construit

Le site repose sur quelques services en ligne, choisis parce qu'ils sont **gratuits à l'échelle d'un comité**, ne demandent aucune administration de serveur et peuvent un jour être remplacés par un hébergement propre à l'UFOLEP. Ce chapitre présente chaque pièce, puis la façon dont elles travaillent ensemble.

## Le schéma d'ensemble

<div class="schema">
  <div class="schema-etape"><span class="n">1</span><b>Les navigateurs</b>Téléphones, ordinateurs, écran géant : affichent les pages et font les calculs lourds.<span class="statut">Chez chaque personne</span></div>
  <span class="schema-fleche">↔</span>
  <div class="schema-etape"><span class="n">2</span><b>Le site</b>Construit les pages, vérifie les droits, enregistre les saisies.<span class="statut">Cloudflare Workers</span></div>
  <span class="schema-fleche">↔</span>
  <div class="schema-etape"><span class="n">3</span><b>La base de données</b>Comptes, tournois, équipes, résultats, fichiers, règles d'accès.<span class="statut">Supabase, Union européenne</span></div>
</div>
<p class="schema-legende">Une exception : pendant le tournoi, les téléphones du public et l'écran géant lisent les résultats directement dans la base, sans passer par le site.</p>

<div class="schema">
  <div class="schema-etape"><span class="n">4</span><b>Le code source</b>Toutes les versions du site, publiques et datées.<span class="statut">GitHub</span></div>
  <span class="schema-fleche">→</span>
  <div class="schema-etape"><span class="n">5</span><b>Les vérifications</b>Tests automatiques à chaque proposition de modification.<span class="statut">GitHub, « CI »</span></div>
  <span class="schema-fleche">→</span>
  <div class="schema-etape"><span class="n">6</span><b>La mise en ligne</b>Automatique dès qu'une modification est acceptée.<span class="statut">Vers Cloudflare</span></div>
  <span class="schema-fleche">+</span>
  <div class="schema-etape"><span class="n">7</span><b>Les e-mails</b>Demandes d'accès, décisions, liens de connexion.<span class="statut">Resend</span></div>
</div>
<p class="schema-legende">Le chapitre 8 détaille le passage du code au site en ligne.</p>

## Les pièces, une par une

| Pièce | Service | Rôle |
|---|---|---|
| Hébergement du site | **Cloudflare Workers** (offre gratuite) | Fait tourner le site : construit chaque page, contrôle qui est connecté, enregistre les saisies après vérification. Le site est un « Worker », un petit programme exécuté dans les centres de données de Cloudflare au plus près de la personne. |
| Base de données | **Supabase** (PostgreSQL), région UE | Range toutes les données en tables et applique elle-même les règles d'accès ligne par ligne (chapitre 6). Elle contient aussi des fonctions qui vérifient chaque écriture importante (droits, délais, verrous). |
| Connexion des comptes | Supabase (service d'authentification) | Comptes par e-mail et mot de passe, lien de connexion par e-mail ; session « anonyme » pour le staff, sans compte, rattachée à son lien. |
| Fichiers déposés | Supabase (espace de fichiers) | Affiches, logos de structure, plans du site, photos d'accueil du dispositif. |
| Direct de l'écran géant | Supabase (temps réel) | Envoie un simple signal « ça a changé » à l'écran géant et à la table, qui relisent alors les données ; le signal ne contient aucune donnée. |
| Tâches planifiées | Dans la base | Chaque nuit, archivage des tournois terminés depuis 30 jours ; chaque heure, figement de la liste des équipes pour le défi « Tous présents ». |
| E-mails | **Resend** | Envoi des e-mails : nouvelle demande d'accès aux architectes, décision à la personne, confirmation d'adresse et lien de connexion (Supabase passe par Resend pour ces deux derniers). |
| Adresses | Géoplateforme (service public de l'État) | Suggestion d'adresse pendant l'inscription ; seule l'adresse tapée est envoyée. |
| Code source | **GitHub** | Conserve le code, son historique, et lance les vérifications et la mise en ligne. |

Le site est écrit avec **Next.js**, un outil très répandu pour fabriquer des sites internet, adapté à Cloudflare par un module de conversion (OpenNext). Les polices (Bebas Neue, Inter) et les logos sont fournis par le site lui-même : aucune page n'appelle un service extérieur de polices ou de statistiques.

## Pourquoi les calculs lourds se font dans le navigateur

L'offre gratuite de Cloudflare limite le temps de calcul du site à environ **10 millisecondes par demande**. C'est largement assez pour afficher une page ou enregistrer un score, mais pas pour fabriquer un planning, un PDF ou un fichier Excel. Plutôt que de payer un serveur plus puissant, le site confie ces travaux au **navigateur** de la personne qui les demande, qui dispose de bien plus de puissance :

- la **génération du planning** (des milliers d'essais pour trouver la meilleure rotation), faite en arrière-plan sans figer l'écran ; la base revérifie ensuite les règles absolues à l'enregistrement ;
- le **classement**, recalculé par chaque téléphone à partir des résultats lus dans la base ;
- les **défis et le radar**, calculés de la même façon ;
- les **PDF** (feuilles de route, fiches d'atelier, planning, palmarès, bilan), les **fichiers Excel** (modèle, import, exports) et la **carte d'équipe** ;
- la réduction des images et la conversion d'une affiche PDF en image, au moment du dépôt.

Les comptes qui portent sur des données personnelles (statistiques de participation, saison, doublons possibles) sont faits **par la base**, qui ne renvoie que des totaux : les fiches ne quittent pas la base pour produire un chiffre.

Les règles du jeu (barème, classement, rotation, défis) sont écrites **une seule fois**, dans une partie du code indépendante des services utilisés, et testées en détail. C'est exactement le même calcul qui tourne sur le téléphone d'un parent, à la table de marque, sur l'écran géant et au moment de la clôture.

## Comment circule un résultat le jour J

1. L'animateur·rice saisit un score sur son téléphone.
2. Le site vérifie son droit, le délai de correction et les cartes coachs, calcule les points selon le barème de l'atelier, puis les enregistre dans la base, qui revérifie à son tour. Deux saisies simultanées ne s'écrasent jamais.
3. Les téléphones du public relisent les résultats **directement dans la base à intervalle régulier** (10 secondes par défaut, réglable par l'architecte dans Paramètres ; seulement quand la page est visible) et recalculent le classement.
4. L'écran géant et la table reçoivent le signal temps réel et se mettent à jour en moins de quelques secondes ; une relecture régulière sert de secours (même réglage pour l'écran géant ; 10 secondes pour la table).

Ce choix tient la charge d'une centaine de téléphones par tournoi sur les offres gratuites, sans ouvrir de connexion permanente par spectateur.

> **À retenir** Le site tourne sur Cloudflare Workers, les données et les comptes sont chez Supabase dans l'Union européenne, les e-mails partent par Resend et le code vit sur GitHub. Pour rester gratuit, le serveur fait le minimum : le planning, le classement, les PDF et les Excel sont calculés dans le navigateur, et le public lit les résultats directement dans la base, toutes les 10 secondes par défaut.
