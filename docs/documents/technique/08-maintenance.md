# Faire évoluer et maintenir

Ce chapitre s'adresse à la personne qui reprendra le site : un·e développeur·se, un partenaire technique, ou l'architecte qui veut comprendre ce qui se passe quand on change quelque chose. Il dit où se trouve chaque partie du code, comment une modification arrive en ligne et quels réglages le site attend. Le pas-à-pas complet de la mise en ligne est dans le **guide de mise en ligne**, `docs/deploiement.md`, écrit lui aussi pour une personne qui n'est pas développeuse.

## Où est le code

Tout le site tient dans un seul **dépôt de code** sur GitHub (adresse au chapitre 10). Un dépôt est un dossier partagé qui garde chaque version de chaque fichier, avec la date, l'auteur·rice et la raison de chaque changement. Ses principaux dossiers :

| Dossier | Ce qu'il contient |
|---|---|
| `src/app` | Les pages du site, rangées comme leurs adresses (chapitre 4). |
| `src/components` | Les morceaux d'écran réutilisés : formulaires, tableaux, bulle du didacticiel, écran géant… |
| `src/domain` | **Les règles du jeu** : barème, classement, rotation, phase finale, défis. Indépendantes de tout service, entièrement testées. |
| `src/lib` | Le lien entre les pages, la base et les règles : lecture et écriture des données, PDF, Excel, e-mails. |
| `src/content` | Les textes de la page Aide et des parcours du didacticiel, et la date de version des documents téléchargeables. |
| `supabase/migrations` | La structure de la base, fichier par fichier, dans l'ordre (voir plus bas). |
| `supabase/seed.sql` | Les données de départ : comités, dispositif UFOSTREET, catalogue d'activités. |
| `tests` | Les tests automatiques (voir plus bas). |
| `scripts` | Petits programmes à lancer à la main : nommer le premier architecte, charger les périmètres QPV et la liste des communes rurales, fabriquer ce document et la présentation. |
| `docs` | Le guide de mise en ligne, les spécifications et les plans de chaque module, les textes de ce document. |
| `public` | Les fichiers servis tels quels : logos, polices, documents téléchargeables. |

Chaque module a été conçu en deux temps, et les deux écrits sont conservés : une **spécification** (ce que le module doit faire et pourquoi, dans `docs/superpowers/specs`) puis un **plan** (les étapes de réalisation, dans `docs/superpowers/plans`). Ce sont les meilleurs points d'entrée pour comprendre une fonction. En cas d'écart, **le code fait foi**.

## Comment une modification arrive en ligne

<div class="schema">
  <div class="schema-etape"><span class="n">1</span><b>Proposer</b>La modification est faite sur une branche à part, puis proposée.<span class="statut">Demande de fusion</span></div>
  <span class="schema-fleche">→</span>
  <div class="schema-etape"><span class="n">2</span><b>Vérifier</b>GitHub lance seul les tests ; le résultat s'affiche en vert ou en rouge.<span class="statut">« CI »</span></div>
  <span class="schema-fleche">→</span>
  <div class="schema-etape"><span class="n">3</span><b>Préparer la base</b>Si le module ajoute des migrations, on les applique d'abord.<span class="statut">Guide, étape 9</span></div>
  <span class="schema-fleche">→</span>
  <div class="schema-etape"><span class="n">4</span><b>Fusionner</b>La modification rejoint la branche principale, « main ».<span class="statut">Fusion</span></div>
  <span class="schema-fleche">→</span>
  <div class="schema-etape"><span class="n">5</span><b>Mettre en ligne</b>Le site est reconstruit et publié chez Cloudflare.<span class="statut">« Déploiement »</span></div>
</div>
<p class="schema-legende">Une « branche » est une copie de travail du code ; « main » est la version qui est en ligne.</p>

Deux automatismes de GitHub (appelés *workflows*, rangés dans `.github/workflows`) font le travail :

- **« CI »** (vérifications automatiques), lancé à chaque proposition de modification et à chaque fusion. Il comprend trois séries : le contrôle de l'écriture du code, la vérification des types, les tests des règles et la construction complète du site ; les tests de la base de données, sur une base PostgreSQL jetable ; les tests « de bout en bout », où un vrai navigateur parcourt le site comme un·e utilisateur·rice, sur une copie locale complète de Supabase.
- **« Déploiement »**, lancé à chaque fusion dans « main » (ou à la main depuis GitHub) : il reconstruit le site et le publie chez Cloudflare. Un seul déploiement à la fois.

Le déploiement **n'attend pas** la fin des vérifications : la règle est de ne fusionner qu'une proposition dont les vérifications sont au vert. Si un test échoue après une fusion (e-mail « CI failed » reçu par le porteur), le site en ligne a déjà la nouvelle version : il faut corriger vite, ou revenir en arrière par une nouvelle fusion.

Les mêmes vérifications se lancent sur un poste de développement :

| Pour | Commande |
|---|---|
| Contrôler l'écriture et les types | `pnpm lint`, `pnpm typecheck` |
| Tester les règles du jeu et les fonctions | `pnpm test:unit` |
| Tester la base et ses règles d'accès | `pnpm test:db` (base PostgreSQL jetable, ne touche à rien d'autre) |
| Parcourir le site avec un vrai navigateur | `pnpm test:e2e` (copie locale de Supabase démarrée) |
| Fabriquer le document technique | `pnpm documents:technique` |

## Les migrations de la base

Une **migration** est un fichier qui décrit un changement de structure de la base : une table nouvelle, une colonne, une règle d'accès, une fonction de contrôle. Les fichiers portent une date dans leur nom et s'appliquent **dans l'ordre**, une seule fois chacun. Trois règles :

1. **Ne jamais modifier une migration déjà appliquée en production** : on en écrit une nouvelle qui corrige.
2. **Appliquer les migrations avant de fusionner** le code qui en a besoin. Le guide de mise en ligne (étape 9) donne, module par module, l'ordre et les vérifications à faire après.
3. Toute nouvelle table active ses règles d'accès ligne par ligne et donne ses droits explicitement : Supabase n'accorde **aucun droit par défaut**, et une table sans droit rend le site muet. Toute nouvelle fonction de contrôle s'exécute avec des droits fixés et un chemin de recherche vide, pour qu'on ne puisse pas la détourner.

On applique les migrations soit en ligne de commande (outil Supabase), soit sans terminal, en copiant chaque fichier dans l'éditeur de requêtes de Supabase.

## Les réglages nécessaires

Le site a besoin de quelques réglages, donnés **par leur nom et leur rôle** ci-dessous. Leurs valeurs ne figurent dans aucun document : les secrets sont enregistrés chez Cloudflare ou dans GitHub, et les réglages locaux dans un fichier jamais envoyé dans le dépôt. Le fichier `.env.example` du dépôt en donne la liste, sans valeur.

<div class="reglages">

| Réglage | Rôle | Où il vit | Secret ? |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Adresse de la base de données. | Intégré au site à sa construction | Non (visible par tout navigateur) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Clé publique d'accès à la base ; les règles d'accès s'appliquent à elle. | Intégrée au site à sa construction | Non |
| `SUPABASE_SERVICE_ROLE_KEY` | Clé de service : accès complet à la base, réservé au serveur du site. | Secret du site chez Cloudflare | **Oui, le plus sensible** |
| `RESEND_API_KEY` | Clé d'envoi des e-mails. | Secret chez Cloudflare (et réglage d'envoi de Supabase) | Oui |
| `MAIL_FROM` | Adresse d'expédition des e-mails, sur un domaine validé chez Resend. | Chez Cloudflare | Non |
| `APP_URL` | Adresse publique du site, pour les liens des e-mails et les QR codes. | Configuration du site (`wrangler.jsonc`) et chez Cloudflare | Non |
| `RATE_LIMIT_SALT` | Ingrédient secret de l'empreinte qui limite les envois d'inscriptions (chapitre 6) ; obligatoire. | Secret chez Cloudflare | Oui |
| `STAFF_TOKEN_KEY` | Chiffre les liens staff pour les réafficher ; à ne pas changer pendant un tournoi. | Secret chez Cloudflare | Oui |
| `CLOUDFLARE_API_TOKEN` | Autorise GitHub à publier le site chez Cloudflare. | Secret du dépôt GitHub | Oui |
| `CLOUDFLARE_ACCOUNT_ID` | Désigne le compte Cloudflare visé par le déploiement. | Automatisme « Déploiement » | Non |
| `WRANGLER_SEND_METRICS` | Désactive l'envoi de statistiques d'usage de l'outil de Cloudflare. | Automatisme « Déploiement » | Non |
| `TEST_DATABASE_URL` | Adresse de la base jetable des tests de la base. | Poste de développement | Non |
| `PW_CHROMIUM_PATH` | Facultatif : navigateur à utiliser pour fabriquer ce document. | Poste de développement | Non |

</div>

S'y ajoutent des réglages faits **dans les tableaux de bord** des services, décrits par le guide de mise en ligne : chez Supabase, la connexion anonyme activée (pour le staff), l'adresse du site et l'unique adresse de retour autorisée après connexion (jamais de joker), l'envoi des e-mails de connexion par Resend et leurs modèles ; chez Resend, le domaine d'envoi. Enfin, l'architecte règle depuis l'administration (« Paramètres ») l'activation des responsables de comité.

Les erreurs à ne jamais commettre, rappelées par le guide : envoyer un fichier de réglages dans le dépôt, partager la clé de service, créer la base hors de l'Union européenne, donner à une valeur secrète un nom qui commence par `NEXT_PUBLIC_` (tout ce qui porte ce préfixe est visible de tous).

Attention : le fichier de réglages local d'un poste de développement peut viser la **base de production**. Les tests de bout en bout et tout script qui écrit dans la base se lancent uniquement sur une copie locale.

## Régénérer les documents

Le document technique et la présentation sont à **refaire à chaque module qui change le site**. Le texte du document est dans `docs/documents/technique` (un fichier par chapitre), celui de la présentation dans `docs/documents/presentation`. Le script de fabrication refuse de produire le fichier si le texte contient une valeur qui ressemble à une clé ou à un identifiant d'accès, puis met à jour la date de version affichée dans la page « Documents ». La mise en page du PDF repose sur Paged.js, dont la version est **figée** dans le projet : deux corrections de mise en page dépendent de son fonctionnement interne et sont à revérifier si on change de version. Les textes de la page Aide et du didacticiel (`src/content`) suivent la même règle : à relire chaque fois qu'un module change un écran, un message ou une règle.

> **À retenir** Le code est sur GitHub ; chaque proposition est vérifiée automatiquement (« CI ») et chaque fusion dans « main » met le site en ligne (« Déploiement »). Les migrations de la base s'appliquent dans l'ordre, avant la fusion, sans jamais modifier une migration passée. Les réglages se citent par leur nom ; leurs valeurs restent chez Cloudflare, GitHub ou sur le poste, jamais dans un document. Le guide `docs/deploiement.md` donne le pas-à-pas complet.
