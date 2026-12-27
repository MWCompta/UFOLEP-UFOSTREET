# Module 10 — Audit complet et feuille de route

- Statut : validé par le porteur (2026-12-27)
- Spec principale : `2026-11-30-plateforme-tournois-ufostreet-design.md`

## 1. Intention

Avant d'aller plus loin, faire le point honnête sur la plateforme telle qu'elle est (failles, défauts majeurs ou mineurs, décisions reportées, problèmes jamais traités ou pas encore repérés), puis en tirer une **feuille de route** pour le porteur : quoi faire ensuite, dans quel ordre, à quel prix.

## 2. Livrables

1. **Rapport d'audit** (français non technique ; **non publié dans le dépôt, qui est public**, tant que les constats critiques et importants retenus ne sont pas corrigés : il est remis au porteur directement) : chaque constat a un identifiant, un axe, une gravité (critique / important / mineur), ce qui se passe concrètement, où, et une proposition de correction avec son effort (petit / moyen / gros).
2. **Corrections des constats critiques** dans ce module (après arbitrage du porteur pour tout ce qui n'est pas critique : maintenant, plus tard, jamais).
3. **Feuille de route** (`docs/audit/feuille-de-route.md`) destinée au porteur : trois horizons (court : avant et autour des premiers tournois ; moyen : plusieurs comités, saison complète, autres dispositifs UFOLEP ; long : national, grand public). Chaque piste : à qui elle sert, ce qu'elle suppose, effort approximatif, dépendances, risques (y compris sortie de l'offre gratuite). Pistes issues de l'audit, des décisions reportées (spec principale § 2, § 14, § 15) et de l'usage réel.

## 3. Axes de l'audit

1. Sécurité : accès aux données (RLS, droits, fonctions), secrets, dépôt public, comptes et sessions, accès staff par lien, formulaires publics (abus).
2. Protection des mineur·es et RGPD : données collectées, qui les voit, durées, archivage, mentions.
3. Fiabilité le jour J : réseau faible, nombreux téléphones, limites des offres gratuites (Cloudflare, Supabase, Resend), erreurs, reprise.
4. Accessibilité et usage mobile.
5. Exactitude : textes affichés, aide, didacticiel et documents fidèles au comportement réel ; incohérences entre modules.
6. Tests, maintenance et exploitation : couverture, CI, dépendances, documentation de déploiement, sauvegardes.

Plus : retrouver dans le code les défauts mineurs laissés de côté aux modules 1 à 8 (aucune liste ne subsiste dans le dépôt) et reprendre ceux du module 9.

## 4. Approches envisagées

- **Audit par axes en parallèle, puis synthèse (retenue)** : un examen par axe sur tout le code, puis dédoublonnage et classement en un seul rapport. Couvre tout le site ; risque de doublons, traité à la synthèse.
- Audit module par module : suit l'historique mais rate les problèmes transverses (droits, secrets, cohérence).
- Outils automatiques seuls (scanners) : rapides mais aveugles aux règles métier et aux textes.

## 5. Règles

- L'audit ne modifie rien : il lit le code, la base locale et le site en ligne en lecture seule (aucune écriture en production, aucun test de charge sur le site en ligne).
- Toute vérification qui touche Supabase se fait sur la base locale.
- Un constat non vérifié est marqué comme « à confirmer », jamais affirmé.
- Pas de jargon dans le rapport ; les références techniques (fichier, ligne) en annexe de chaque constat.
