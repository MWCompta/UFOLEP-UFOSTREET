# Liens

Toutes les adresses utiles pour retrouver le site, son code, ses documents de référence et les services sur lesquels il repose.

## Le site et son code

| Quoi | Adresse |
|---|---|
| Le site en ligne | https://ufostreet.ufolep-tournois-ufolep54.workers.dev |
| Le dépôt de code (public) | https://github.com/MWCompta/UFOLEP-UFOSTREET |

L'adresse du site est celle fournie par Cloudflare ; un sous-domaine propre à la ligue est prévu plus tard. Les pages utiles se trouvent en ajoutant leur chemin à l'adresse du site : `/connexion` pour se connecter, `/demande-acces` pour demander un accès, `/admin/documents` pour télécharger ce document (chapitre 4).

## Les documents de référence

Les documents du dépôt se retrouvent à partir de sa page d'accueil sur GitHub, en suivant les dossiers indiqués.

| Document | Où le trouver | Ce qu'il contient |
|---|---|---|
| *Livret Concept UFO STREET 2021* | Document de l'UFOLEP, auprès du porteur | Le règlement officiel : familles de défis, barèmes, ruptures, phase finale, répartition des ateliers. |
| *Cahier des charges Sport Société UFOSTREET 2026-2027* | Document de l'UFOLEP, auprès du porteur | Catégories de la saison, qualification nationale, affiliations, repères demandés aux comités. |
| Guide de mise en ligne | Dépôt, `docs/deploiement.md` | Création des comptes, réglages, premier déploiement, mises à jour de la base module par module. |
| Spécifications des modules | Dépôt, dossier `docs/superpowers/specs` | Pour chaque module : objectifs, options comparées, décisions du porteur, comportement attendu. |
| Plans de réalisation | Dépôt, dossier `docs/superpowers/plans` | Les étapes de construction de chaque module. |
| Rotation de Lunéville 2026 | Dépôt, dossier `docs/references` | La rotation réelle (numéros d'équipes uniquement) qui sert de référence au générateur de planning. |
| Texte de ce document | Dépôt, dossier `docs/documents/technique` | Un fichier par chapitre, à mettre à jour avec le site. |
| Liste des réglages | Dépôt, fichier `.env.example` | Les noms des réglages, sans aucune valeur (chapitre 8). |

## Les services utilisés

| Service | Adresse | Rôle |
|---|---|---|
| Cloudflare | https://dash.cloudflare.com | Hébergement du site, secrets du site. |
| Supabase | https://supabase.com | Base de données, comptes, fichiers, temps réel ; projet hébergé dans l'Union européenne (Irlande). |
| Resend | https://resend.com | Envoi des e-mails. |
| GitHub | https://github.com | Code source, vérifications automatiques, déploiement. |
| Géoplateforme | https://data.geopf.fr | Service public d'adresses de l'État, appelé par le navigateur pendant la saisie d'une adresse et lors d'un import Excel. |
| data.gouv.fr | https://www.data.gouv.fr | Source des périmètres officiels des quartiers prioritaires et de la liste des communes France Ruralités Revitalisation, chargés une fois dans la base. |

> **À retenir** Le site est à l'adresse https://ufostreet.ufolep-tournois-ufolep54.workers.dev et son code, public, à l'adresse https://github.com/MWCompta/UFOLEP-UFOSTREET. Le livret et le cahier des charges sont des documents de l'UFOLEP ; le guide de mise en ligne, les spécifications et les plans sont dans le dépôt.
