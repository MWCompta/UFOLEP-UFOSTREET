# Mise en ligne de la plateforme (Supabase + Cloudflare)

Ce guide est écrit pour une personne qui n'est pas développeuse. Comptez 1 h à 1 h 30. Tout est gratuit à cette échelle.

Le jour d'un tournoi, suivez la [fiche jour J](jour-j.md) (quoi imprimer, quoi ouvrir, que faire en cas de panne). Capacité mesurée des pages publiques : [compte rendu du test de charge](test-de-charge.md).

Vous aurez besoin : d'un ordinateur avec le projet installé (`pnpm install` déjà fait), d'une adresse e-mail, et de pouvoir copier-coller des commandes dans un terminal ouvert dans le dossier du projet.

Notation : `<APP_URL>` désigne l'adresse publique du site (par exemple `https://ufostreet.mon-compte.workers.dev`). Vous la connaîtrez à l'étape 6.

## 1. Créer le projet Supabase (base de données et connexion)

1. Créez un compte gratuit sur <https://supabase.com> puis cliquez sur « New project ».
2. Choisissez une région de l'Union européenne, par exemple **Ireland (eu-west-1)** (région du projet en production), **Frankfurt (eu-central-1)** ou **Paris (eu-west-3)**. Ne choisissez jamais une région hors UE (données personnelles de mineur·es).
3. Notez le mot de passe de base de données choisi (gestionnaire de mots de passe).
4. Attendez la fin de la création (2 à 3 minutes).
5. Menu **Authentication > Sign In / Providers** : activez **Allow anonymous sign-ins**.
   Limite de connexions anonymes (accès staff) : 300 par heure (Authentication > Rate Limits), adaptée au nombre de bénévoles d'un tournoi.
6. Menu **Project Settings > API** : relevez trois valeurs, utilisées plus loin :
   - `Project URL` (devient `NEXT_PUBLIC_SUPABASE_URL`) ;
   - clé `anon` / publishable (devient `NEXT_PUBLIC_SUPABASE_ANON_KEY`) ;
   - clé `service_role` / secret (devient `SUPABASE_SERVICE_ROLE_KEY`). **Cette clé est secrète** : voir la liste « À ne pas faire ».
7. Notez aussi la « Project ref » (les lettres dans l'URL du tableau de bord, `https://supabase.com/dashboard/project/<ref>`).

## 2. Envoyer la structure de la base

Dans le terminal, à la racine du projet :

```bash
pnpm exec supabase login
pnpm supabase link --project-ref <ref>
pnpm supabase db push
```

`link` demande le mot de passe de base de données de l'étape 1. `db push` crée toutes les tables et règles de sécurité.

## 3. Charger les données de départ

Les comités, dispositifs et le catalogue de départ sont dans `supabase/seed.sql`. Deux possibilités :

- **Sans terminal** : dans Supabase, menu **SQL Editor > New query**, collez tout le contenu du fichier `supabase/seed.sql`, puis **Run**.
- **Avec psql** : `psql "<chaîne de connexion>" -f supabase/seed.sql` (la chaîne se trouve dans **Project Settings > Database > Connection string**).

À faire une seule fois.

## 4. Compte Cloudflare

1. Créez un compte gratuit sur <https://dash.cloudflare.com/sign-up>.
2. Dans le terminal : `pnpm exec wrangler login` (une page web s'ouvre, acceptez).

## 5. Compte Resend (envoi des e-mails)

1. Créez un compte gratuit sur <https://resend.com>.
2. **API Keys > Create API Key** : copiez la clé (`RESEND_API_KEY`).
3. **Domains** : ajoutez et validez votre domaine d'envoi (ajout de quelques lignes DNS chez votre hébergeur de nom de domaine). L'adresse d'expédition (`MAIL_FROM`) doit appartenir à ce domaine, par ex. `UFOLEP Tournois <tournois@votre-domaine.fr>`.
   Sans domaine validé, Resend n'envoie qu'à votre propre adresse : suffisant pour un essai, pas pour la mise en service.

## 5 bis. E-mails de connexion et de création de compte

Le lien de connexion et l'e-mail de confirmation d'une nouvelle adresse sont envoyés par le site lui-même, avec Resend : il n'y a **pas** de « Custom SMTP » ni de modèle d'e-mail à régler dans Supabase pour eux. À vérifier :

1. `RESEND_API_KEY` et `MAIL_FROM` sont enregistrés (étape 6). Sans `RESEND_API_KEY`, aucun e-mail ne part.
2. Le domaine de `MAIL_FROM` est validé dans Resend (étape 5).
3. `APP_URL` est l'adresse publique du site : les liens en dépendent.
4. `RATE_LIMIT_SALT` est enregistré (étape 6) : ces deux formulaires l'exigent en production, sans lui aucun e-mail ne part.

La page répond toujours de la même façon, avant l'envoi : si un e-mail n'arrive pas, la cause est dans les journaux du Worker (« Échec de l'envoi »).

Les envois sont limités à 3 par heure pour une même adresse et 10 par heure depuis une même connexion (migration `20270102002850`, à appliquer avant la mise en ligne). Au-delà, la page répond comme d'habitude mais rien ne part.

Ensuite, essayez avec une adresse extérieure à l'équipe : une création de compte sur `<APP_URL>/demande-acces`, puis un lien de connexion sur `<APP_URL>/connexion`.

## 6. Mettre en ligne (premier déploiement)

Deux familles de variables :

- **À la construction du site (build)** : `NEXT_PUBLIC_SUPABASE_URL` et `NEXT_PUBLIC_SUPABASE_ANON_KEY` sont intégrées au code au moment de `pnpm run deploy`. Placez-les dans un fichier `.env.local` à la racine (ce fichier n'est jamais envoyé sur Git) :

  ```
  NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co
  NEXT_PUBLIC_SUPABASE_ANON_KEY=<clé anon>
  ```

- **À l'exécution (secrets du Worker)** : `SUPABASE_SERVICE_ROLE_KEY` (obligatoire aussi pour l'inscription publique des équipes, qui passe par le serveur), `RESEND_API_KEY`, `MAIL_FROM`, `APP_URL`, `RATE_LIMIT_SALT` (limitation de débit des inscriptions : chaîne aléatoire d'au moins 32 caractères, ex. `openssl rand -base64 32`), `STAFF_TOKEN_KEY` (clé de chiffrement des liens staff, voir plus bas). Elles sont stockées chez Cloudflare, pas dans le code.

Étapes :

1. Premier déploiement (crée le site chez Cloudflare) :

   ```bash
   pnpm run deploy
   ```

   À la fin, Cloudflare affiche l'adresse du site, par ex. `https://ufostreet.<votre-compte>.workers.dev`. C'est votre `<APP_URL>` (sans `/` final).

2. Tant que les secrets ci-dessous (APP_URL, clé service, Resend) ne sont pas enregistrés, le site n'est pas utilisable (demandes d'accès et e-mails échouent). Enregistrez-les (chaque commande demande la valeur, qui ne s'affiche pas), puis relancez `pnpm run deploy` si le site ne les prend pas en compte :

   ```bash
   pnpm exec wrangler secret put SUPABASE_SERVICE_ROLE_KEY
   pnpm exec wrangler secret put RESEND_API_KEY
   pnpm exec wrangler secret put MAIL_FROM
   pnpm exec wrangler secret put APP_URL
   pnpm exec wrangler secret put RATE_LIMIT_SALT
   pnpm exec wrangler secret put STAFF_TOKEN_KEY
   ```

3. Dans Supabase, **Authentication > URL Configuration** :
   - **Site URL** : `<APP_URL>` ;
   - **Redirect URLs** : ajoutez exactement `<APP_URL>/auth/callback`. Pas de joker (`*`).
     Sans passer par le terminal : tableau de bord Cloudflare > Workers & Pages > votre Worker > **Settings > Variables and Secrets** > **Add**, type **Secret**, nom et valeur, puis **Deploy**. Sans `SUPABASE_SERVICE_ROLE_KEY` et `RATE_LIMIT_SALT`, les inscriptions publiques (`/t/<tournoi>/inscription`) sont refusées (en production, l'absence de `RATE_LIMIT_SALT` bloque volontairement l'envoi).
4. Pour les déploiements suivants, rien à lancer : chaque fusion dans `main` est mise en ligne par GitHub après des vérifications réussies (voir [Secrets GitHub et mise en ligne automatique](#10-secrets-github-et-mise-en-ligne-automatique)). Les secrets sont conservés. `pnpm run deploy` depuis un ordinateur reste possible en dépannage, mais saute ces vérifications.

Pour tester en local avant de publier : `pnpm run preview` (simule l'environnement Cloudflare sur votre ordinateur). Les variables d'exécution se lisent alors dans un fichier `.dev.vars` (à ne jamais committer) qui doit contenir `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `MAIL_FROM`, `RATE_LIMIT_SALT`, `STAFF_TOKEN_KEY` et `APP_URL=http://localhost:8787`. Pour que la connexion fonctionne pendant ce test, ajoutez temporairement `http://localhost:8787/auth/callback` (exacte, sans joker) aux Redirect URLs de Supabase, puis retirez-la ensuite.

### Clé des liens staff (`STAFF_TOKEN_KEY`)

Le chargé de tournoi peut réafficher le lien (et le QR code) d'un accès staff encore actif. Pour cela, le lien est conservé **chiffré** en base (AES-GCM 256) ; la clé n'est jamais en base, seulement dans ce secret.

1. Générez une clé (32 octets aléatoires, en base64 — 44 caractères terminés par `=`) :

   ```bash
   openssl rand -base64 32
   ```

2. Enregistrez-la : `pnpm exec wrangler secret put STAFF_TOKEN_KEY` (ou tableau de bord Cloudflare, type **Secret**), puis, pour les tests locaux, dans `.dev.vars` (et `.env.local` pour `pnpm dev`).
3. Sans clé (ou clé invalide), tout fonctionne sauf le réaffichage : les nouveaux accès ne sont pas conservés chiffrés et la liste indique « Réaffichage indisponible (clé de chiffrement absente). ». Le lien reste affiché une fois, à la création.
4. Ne changez pas la clé en cours de tournoi : les liens chiffrés avec l'ancienne ne peuvent plus être réaffichés (les accès eux-mêmes restent valables). En cas de fuite de la clé, changez-la et révoquez puis recréez les accès actifs.

## 7. Nommer le premier architecte (vous)

1. Ouvrez `<APP_URL>/connexion` et créez votre compte avec votre e-mail (confirmez par le lien reçu).
2. Ajoutez temporairement `NEXT_PUBLIC_SUPABASE_URL` (déjà présent) et `SUPABASE_SERVICE_ROLE_KEY=<clé service_role>` dans `.env.local`, puis lancez dans le terminal :

   ```bash
   pnpm bootstrap:architect <votre-email>
   ```

3. **Supprimez ensuite la ligne `SUPABASE_SERVICE_ROLE_KEY` de `.env.local`** (ne la committez jamais).
4. Reconnectez-vous : l'espace d'administration est accessible.

## 8. Essai complet d'une demande d'accès

1. Dans une fenêtre de navigation privée, ouvrez `<APP_URL>/demande-acces` et déposez une demande.
2. Reconnectez-vous en architecte, ouvrez **Demandes**, acceptez la demande.
3. Vérifiez que l'e-mail est bien reçu et que la personne accède à son espace.

Si l'e-mail n'arrive pas : vérifiez le domaine dans Resend et la valeur de `MAIL_FROM`.

## 9. Mises à jour de la base (nouveaux modules)

Chaque module ajoute des fichiers dans `supabase/migrations/` (noms datés, à appliquer **dans l'ordre**).

- Avec la ligne de commande : `pnpm supabase link --project-ref <ref>` puis `pnpm supabase db push` (seules les migrations absentes de la base sont envoyées).
- Sans terminal : copier le contenu de chaque nouveau fichier, dans l'ordre, dans **SQL Editor → New query → Run**, puis noter sa version dans `supabase_migrations.schema_migrations`.
- Pour lister les versions déjà notées (lecture seule) : `select version from supabase_migrations.schema_migrations order by version;`.
- Rappel important : Supabase **n'accorde aucun droit par défaut** sur les nouvelles tables. Chaque migration contient ses propres `grant` ; ne jamais les retirer, sinon le site ne peut plus lire les données (symptôme : connexion qui « boucle » ou pages vides).
- **Ordre : migrations d'abord, puis fusion.** Appliquer les nouvelles migrations en production, puis fusionner dans `main` (mise en ligne automatique). Si une migration du dépôt manque en production, la mise en ligne s'arrête avant de publier quoi que ce soit, avec le message « Migrations à appliquer en production avant la mise en ligne : … » (voir [section 10](#10-secrets-github-et-mise-en-ligne-automatique)).
- Avant d'appliquer des migrations, lancer une sauvegarde (voir [Sauvegardes et restauration](#11-sauvegardes-et-restauration)).

Module 2 (tournois et inscriptions) : migrations `20261203000700` à `20261203000750`. La saison 2026-2027 et ses 4 catégories sont créées par la migration `…750` (plus besoin de les saisir à la main).

Module 2 bis (retours d'usage) : migrations `20261204000800` (QPV/ZRR), `…810` (rôle « Staff complet » et lien staff réaffichable), `…820` (import Excel d'équipes), `…830` (joueur·ses seul·es), `…840` (proposition d'équipes) et `…850` (équipes sans référent·e). **Ordre impératif** :

1. Avant tout, vérifier qu'aucune équipe n'a de valeur QPV/ZRR saisie à la main : `select priority_area, count(*) from public.teams group by 1;` (la migration 800 supprime cette colonne). Exporter les lignes concernées si besoin.
2. Appliquer les migrations 800 à 850 dans l'ordre.
3. Charger les périmètres QPV et la liste FRR **avant** de mettre en ligne la nouvelle version (sinon les inscriptions faites entre-temps seraient classées « hors QPV/ZRR » au lieu d'« inconnu ») :
   `pnpm load:priority-areas <qpv.geojson> <frr.csv>` — le script lit `NEXT_PUBLIC_SUPABASE_URL` et `SUPABASE_SERVICE_ROLE_KEY` dans `.env.local` (vérifier qu'il vise bien la production : il affiche la base visée avant d'écrire), ou `--pg <url>` pour une connexion PostgreSQL directe. Options de noms de colonnes : voir l'en-tête de `scripts/load-priority-areas.ts`.
4. Ajouter le secret **`STAFF_TOKEN_KEY`** (clé de chiffrement des liens staff). Générez-la avec `openssl rand -base64 32`, puis dans Cloudflare : **Workers & Pages → votre Worker → Settings → Variables and Secrets → Add** (type **Secret**). Voir « Clé des liens staff » plus haut.
5. Fusionner dans `main` aussitôt (le déploiement est automatique) : entre l'étape 2 et la mise en ligne, l'ancienne fiche équipe ne fonctionne plus.
6. Si des inscriptions avec coordonnées existaient avant le chargement, recalculer :
   `update public.players p set (in_qpv, qpv_code, in_frr) = (select * from public.locate_priority_areas(p.longitude, p.latitude, p.insee_code)) where p.longitude is not null or p.insee_code is not null;` (idem pour `public.free_agents`).

Rotation de `STAFF_TOKEN_KEY` : changer la clé rend impossible le réaffichage des liens chiffrés avec l'ancienne (les accès restent valables, seul l'affichage du lien et du QR est perdu). Pour retrouver un lien, révoquer puis recréer l'accès.

Données chargées en production le 3 décembre 2026 : 1 584 périmètres QPV 2024 (ANCT, data.gouv.fr « Quartiers prioritaires de la politique de la ville (QPV) », fichier `QP2024_France_Hexagonale_Outre_Mer_WGS84.geojson`) et 19 933 communes FRR (zonage DGCL de juillet 2025, colonne `zonage_frr_juillet_2025` ≠ « non classée » du jeu data.gouv.fr « Exonération de CFE par commune en 2026 » ; les communes classées « partiellement » sont comptées FRR). À recharger en cas de révision du zonage.

Import Excel : le navigateur localise l'adresse de chaque joueur·se via la Géoplateforme (résultat accepté si score ≥ 0,6 et code postal/ville concordants) ; le serveur calcule QPV/ZRR depuis ces coordonnées. Adresse non trouvée ou service injoignable : QPV/ZRR « inconnu », l'import reste possible. Les équipes formées à partir des joueur·ses seul·es n'ont pas de référent·e.

Module 3a (planning de rotation) : migration `20261205000900` (format de rupture des activités, ateliers « en rotation », tables du planning et des rencontres, enregistrement, publication et lecture publique / staff). **Ordre impératif** :

1. Appliquer la migration `20261205000900` (elle n'ajoute que des colonnes avec valeur par défaut, des tables et des fonctions : la version en ligne continue de fonctionner).
2. Vérifier les pré-réglages et les droits :
   `select name, rupture_format from public.activities where family_id = 'rupture' and committee_id is null;` (1 contre 1 → `duels`, Agilité et Parkour/Workout → `together`, Talent UFO STREET → `passages`) ;
   `select count(*) filter (where in_rotation), count(*) filter (where not in_rotation) from public.workshops;` (ruptures et défis hors rotation) ;
   `select has_function_privilege('anon', 'public.public_schedule(text)', 'execute');` → `true`, et `select has_table_privilege('anon', 'public.matches', 'select');` → `false`.
3. Fusionner dans `main` (le déploiement est automatique) : l'onglet « Planning » et le bloc « Planning » du staff apparaissent.

Le planning se calcule dans le navigateur du chargé : rien à configurer côté serveur. Le public et le staff ne voient que la dernière version publiée.

Module 3b (plan du site, pages publiques du planning, PDF) : migration `20261209000950` (bucket public `tournament-assets` pour l'image du plan, position des ateliers sur le plan, enregistrement du plan et lecture publique). **Ordre impératif** :

1. Appliquer la migration `20261209000950` (colonnes nullables et fonctions : la version en ligne continue de fonctionner).
2. Vérifier le bucket et les droits :
   `select id, public from storage.buckets where id = 'tournament-assets';` → `public = true` ;
   `select has_function_privilege('anon', 'public.public_site_plan(text)', 'execute');` → `true` ;
   `select has_function_privilege('anon', 'public.set_site_plan(uuid, text)', 'execute');` → `false` (idem pour `public.set_workshop_plan_position(uuid, numeric, numeric)` : réservées aux chargés connectés).
3. Fusionner dans `main` (le déploiement est automatique) : l'onglet « Plan du site », les pages publiques `/t/<slug>/planning`, `/t/<slug>/equipe/<n°>`, `/t/<slug>/atelier/<id>`, la planche de QR et les PDF apparaissent.

Les PDF et les QR (pages publiques et planche) se fabriquent dans le navigateur, hors du calcul du serveur : rien à configurer. Les pages publiques ne font côté serveur qu'une lecture et une mise en forme. Les pages publiques n'affichent aucune donnée de joueur·se ni prénom d'éducateur·rice, et seulement la dernière version publiée (« Planning pas encore publié » sinon). `APP_URL` doit être renseignée : elle sert à construire les adresses des QR.

Module 4a (saisie des résultats, table de marque, classement en direct) : migration `20261210001000` (résultats des rencontres, journal des corrections, cartes coachs, 11 Story, forfaits de journée, tirages au sort, heure de forfait des équipes, lecture publique et staff des résultats). **Ordre impératif** :

1. Appliquer la migration `20261210001000` (tables, une colonne nullable `teams.forfeit_at`, fonctions, `mark_forfeit` redéfinie avec la même signature : la version en ligne continue de fonctionner).
2. Vérifier les droits :
   `select has_function_privilege('anon', 'public.public_results(text)', 'execute');` → `true` ;
   `select has_function_privilege('anon', 'public.save_match_result(uuid, int, jsonb, text)', 'execute');` → `false`, idem pour `public.create_free_match(uuid, uuid, uuid, uuid[])`, `public.save_story_result(uuid, uuid, boolean, int)`, `public.set_tie_draw(uuid, uuid, uuid[])`, `public.declare_day_forfeit(uuid)` et `public.staff_results(uuid)` (réservées au staff et aux chargés connectés) ;
   `select has_table_privilege('anon', 'public.match_results', 'select');` → `false` (idem pour `public.result_corrections` : les motifs et auteurs ne sont jamais publics) ;
   `select count(*) from public.teams where status = 'forfeit' and forfeit_at is null;` → `0` (heure de forfait reprise pour les équipes déjà forfait).
3. Fusionner dans `main` (le déploiement est automatique) : le bouton « Démarrer le tournoi » (onglet Planning), la saisie `/staff/saisie`, la table de marque `/staff/table`, le classement public `/t/<slug>/classement` et les derniers résultats des pages équipe et atelier apparaissent. Deux réglages s'ajoutent à l'onglet Format (« Score d'un forfait (duel) », « Qui saisit les résultats ») ; les tournois existants prennent leurs valeurs par défaut (3, « Animateur·rices et table de marque »).

La saisie n'est possible que pour un tournoi « En cours » dont le planning publié est à jour. Le classement et les derniers résultats sont lus et calculés dans le navigateur du visiteur (toutes les 10 s), hors du calcul du serveur : rien à configurer. Le public ne voit ni joueur·se, ni auteur de saisie, ni motif de correction.

Module 4b (écran géant, chrono piloté, retard, atelier fermé) : migration `20261213001100` (état du déroulé `live_state`, retards par jour `day_delays`, fermeture d'atelier `workshops.closed_at` / `closed_reason`, pilotage par la table de marque, lecture publique `public_live`, signal Realtime _broadcast_ ; `_match_start` (heure d'une rencontre, décalée du retard du jour : le forfait de journée suit les heures réelles), `_result_deadline` et `create_free_match` redéfinies avec la même signature ; droits de `authenticated` sur `workshops` passés colonne par colonne). **Ordre impératif** :

1. Appliquer la migration `20261213001100` (tables neuves, deux colonnes nullables, fonctions : la version en ligne continue de fonctionner ; sans retard ni fermeture, délais et classement sont inchangés).
2. Vérifier les droits et l'état de départ :
   `select has_function_privilege('anon', 'public.public_live(text)', 'execute');` → `true` ;
   `select has_function_privilege('anon', 'public.live_launch(uuid, int, text, int, int, int, int)', 'execute');` → `false`, idem pour `public.live_pause(uuid)`, `public.live_resume(uuid)`, `public.live_stop(uuid)`, `public.live_set_delay(uuid, int, int, timestamptz)`, `public.set_workshop_closed(uuid, boolean, text)` et `public.set_screen(uuid, text, text)` (réservées à la table de marque) ;
   `select has_column_privilege('anon', 'public.workshops', 'closed_reason', 'select');` → `false` (idem pour `'authenticated'` : le motif de fermeture n'est jamais lisible hors des RPC) ;
   droits de `authenticated` (chargés et sessions du staff) sur `workshops` désormais colonne par colonne : lecture de toutes les colonnes sauf `closed_reason`, insertion et modification de toutes sauf `closed_at` et `closed_reason` (fermeture par `set_workshop_closed` seulement). Vérifier :
   `select has_column_privilege('authenticated', 'public.workshops', 'closed_reason', 'select');` → `false` ;
   `select has_column_privilege('authenticated', 'public.workshops', 'closed_at', 'select');` → `true` ;
   `select has_column_privilege('authenticated', 'public.workshops', 'closed_at', 'update');` → `false` (idem pour `'insert'`, et pour `closed_reason` en `'update'` / `'insert'`) ;
   `select has_column_privilege('authenticated', 'public.workshops', 'label', 'update');` → `true` (les autres colonnes restent modifiables par le chargé).
   **Toute colonne ajoutée plus tard à `workshops`** doit être ajoutée à ces droits (`grant select (…)`, `grant insert (…)`, `grant update (…)` pour `authenticated`, test `tests/db/grants.test.ts`) : sinon elle n'est ni lisible ni modifiable par un chargé connecté, et un `select *` sur `workshops` par une session connectée échoue.
   `select count(*) from public.live_state;` → `0` (idem pour `public.day_delays` : aucun déroulé lancé, aucun retard).
3. Vérifier le temps réel (Realtime) :
   `select to_regprocedure('realtime.send(jsonb,text,text,boolean)') is not null;` → `true` (sinon aucun signal n'est envoyé : l'écran géant ne se met à jour que toutes les 10 s) ;
   dans Supabase, **Realtime → Settings** : l'option « Allow public access » (canaux publics) doit rester activée, sinon l'écran géant ne reçoit aucun signal ;
   **Realtime → Inspector** : rejoindre le canal `tournament:verification`, puis dans **SQL Editor** lancer `select realtime.send(jsonb_build_object('at', now()), 'changed', 'tournament:verification', false);` → un message `changed` apparaît dans l'inspecteur.
4. Fusionner dans `main` (le déploiement est automatique) : le bloc « Déroulé en direct » de la table de marque (lancer, pause, reprise, arrêt, retard, ateliers, écran géant), le chrono et le retard sur les pages publiques et la saisie, et l'écran géant `/t/<slug>/ecran` (lien « Écran géant » sur la page du tournoi) apparaissent. Après la mise en ligne, sur un tournoi en cours : ouvrir l'écran géant, lancer un tour depuis la table → le chrono démarre sur l'écran en 3 s environ.

Rien à configurer côté serveur ni secret à ajouter : le chrono se calcule dans le navigateur (corrigé de l'écart d'horloge avec le serveur), l'écran géant et la table relisent `public_live` à chaque signal (relecture de secours toutes les 10 s), les téléphones du public toutes les 10 s. Seuls l'écran géant et la table s'abonnent au temps réel (offre gratuite : 200 connexions simultanées). La table ne peut lancer qu'un créneau prévu à moins de 6 h de l'heure actuelle. Le public ne voit ni motif de fermeture, ni auteur, ni joueur·se.

Module 5 (phase finale) : migration `20261223001200` (tableau de chaque catégorie qualifiée `final_brackets`, rencontres `final_matches`, périodes `final_periods`, journal des corrections `final_corrections` ; verrou du classement préliminaire d'une catégorie qualifiée par déclencheurs ; pilotage par la table de marque `final_*` ; lancement des périodes au chrono `live_launch_final` ; lecture publique `public_finals` ; `_results_payload`, `live_launch`, `set_screen` et `public_live` redéfinies avec la même signature ; contraintes élargies : bloc « Phase finale » du planning, créneau « final » du chrono, mode d'écran « Phase finale »). **Ordre impératif** :

1. Appliquer la migration `20261223001200` (tables neuves, une colonne `live_state.final_slots` avec valeur par défaut, contraintes élargies, fonctions : la version en ligne continue de fonctionner ; sans catégorie qualifiée, saisie, classement et chrono sont inchangés).
2. Vérifier les droits et l'état de départ :
   `select has_function_privilege('anon', 'public.public_finals(text)', 'execute');` → `true` ;
   `select has_function_privilege('anon', 'public.final_qualify(uuid, uuid, uuid[], jsonb)', 'execute');` → `false`, idem pour `public.final_cancel(uuid, uuid)`, `public.final_set_periods(uuid, jsonb)`, `public.final_save_period(uuid, int, int, int, text, text)`, `public.final_add_extra(uuid)`, `public.final_finish(uuid, uuid, int, int, text)`, `public.final_forfeit(uuid, uuid, text)`, `public.final_reopen(uuid, text)` et `public.live_launch_final(uuid, int, jsonb)` (réservées à la table de marque ; `true` pour `'authenticated'`, la base contrôle ensuite le rôle) ;
   `select has_table_privilege('anon', 'public.final_matches', 'select');` → `false` (idem pour `public.final_brackets`, `public.final_periods` et `public.final_corrections` : motifs et auteurs ne sont jamais publics ; seul le chargé connecté lit ces tables, le public et le staff passent par `public_finals`) ;
   `select relname, relrowsecurity from pg_class where relname like 'final\_%' and relkind = 'r' and relnamespace = 'public'::regnamespace;` → `true` pour les quatre tables ;
   contraintes élargies : `select conname, pg_get_constraintdef(oid) from pg_constraint where conname in ('schedule_breaks_kind_check', 'live_state_slot_kind_check', 'live_state_screen_mode_check');` → `'finals'` figure dans `schedule_breaks.kind` et `live_state.screen_mode`, `'final'` dans `live_state.slot_kind` ;
   `select count(*) from pg_trigger where tgname like '%finals_lock%';` → `9` (verrou du classement préliminaire : résultats, forfaits, 11 Story, tirages, équipes, ateliers, rencontres) ;
   `select count(*) from public.final_brackets;` → `0` (aucune catégorie qualifiée).
3. Fusionner dans `main` (le déploiement est automatique) : le bloc « Phase finale » de la table de marque (qualifier, annuler la qualification, saisie par période, terminer, forfait, correction et réouverture avec motif), les périodes à lancer dans « Déroulé en direct », le bouton « Phase finale » de l'écran géant, la page publique `/t/<slug>/finale` (lien « Phase finale » sur la page du tournoi dès qu'une catégorie est qualifiée), le classement final sur `/t/<slug>/classement` (colonne « Place ») et le podium final apparaissent. L'onglet Format reçoit la composition des rencontres (périodes) ; il est figé tant qu'une catégorie est qualifiée.
4. Après la mise en ligne, sur un tournoi en cours dont une catégorie est entièrement saisie : à la table, « Qualifier » la catégorie → le tableau apparaît sur `/t/<slug>/finale` ; « Annuler la qualification » (rien n'est encore lancé) → la page indique « La phase finale n'a pas encore commencé » et l'onglet Format redevient modifiable. Requalifier seulement si le tournoi doit vraiment se poursuivre.

Rien à configurer côté serveur ni secret à ajouter : le tableau et le classement final se calculent dans le navigateur ; `public_finals` est relue au signal temps réel du module 4b (écran géant, table) et toutes les 10 s (pages publiques ; toutes les 60 s pour le lien « Phase finale » de la page du tournoi). Lancer une période ne modifie jamais le retard du jour ; une période lancée mais pas encore saisie peut être relancée (chrono arrêté en cours de période). Une catégorie qualifiée verrouille son classement préliminaire : toute saisie ou correction de rotation, forfait de journée, 11 Story, bonus, tirage ou fermeture d'atelier qui la touche est refusée (« Annulez d'abord la qualification de la catégorie »). Le format « Personnalisé » ne se conduit pas depuis la table. Le public ne voit ni joueur·se, ni motif, ni auteur.

Recalcul de la suite du planning : migration `20261224001300` (enregistrement de la suite `save_schedule_rest` et ses aides internes ; **aucune fonction ni aucun droit existant n'est modifié** ; `teams` reçoit deux colonnes : `schedule_from_round`, premier tour d'une équipe ajoutée en cours de tournoi, et `schedule_absences`, tours où une équipe partie puis revenue n'a pas joué). **Ordre impératif** :

1. Appliquer la migration `20261224001300` **avant la fusion** (deux colonnes avec valeur par défaut et des fonctions neuves : la version en ligne continue de fonctionner ; l'inverse non, la page Planning lit les nouvelles colonnes).
2. Vérifier les droits et l'état de départ :
   `select has_function_privilege('authenticated', 'public.save_schedule_rest(uuid, int, int, jsonb, jsonb)', 'execute');` → `true` (la base contrôle ensuite que l'appelant gère le tournoi) ;
   `select has_function_privilege('anon', 'public.save_schedule_rest(uuid, int, int, jsonb, jsonb)', 'execute');` → `false` ;
   `select has_function_privilege('authenticated', 'public._first_recalculable_round(uuid)', 'execute');` → `false` (idem pour `public._schedule_break_order(uuid)`, `public._frozen_break_indexes(uuid)` et `public._check_schedule_snapshot(uuid, jsonb)`, et pour `'anon'`) ;
   colonne présente : `select data_type, is_nullable from information_schema.columns where table_schema = 'public' and table_name = 'teams' and column_name = 'schedule_from_round';` → `integer`, `YES` ;
   `select has_column_privilege('authenticated', 'public.teams', 'schedule_from_round', 'update');` → `false` (écrite par `save_schedule_rest` seulement) ;
   `select has_column_privilege('anon', 'public.teams', 'schedule_from_round', 'select');` → `false` ;
   `select count(*) from public.teams where schedule_from_round is not null;` → `0` (aucun recalcul encore fait) ;
   colonne d'absences : `select data_type, is_nullable, column_default from information_schema.columns where table_schema = 'public' and table_name = 'teams' and column_name = 'schedule_absences';` → `jsonb`, `NO`, `'[]'::jsonb` ;
   `select has_column_privilege('authenticated', 'public.teams', 'schedule_absences', 'update');` → `false` (écrite par `save_schedule_rest` seulement) ;
   `select has_column_privilege('anon', 'public.teams', 'schedule_absences', 'select');` → `false` ;
   `select count(*) from public.teams where schedule_absences <> '[]';` → `0`.
3. Fusionner dans `main` (le déploiement est automatique) : le bouton « Recalculer la suite du planning » (onglet Planning, « Plus d'actions »), le bandeau « La liste des équipes a changé depuis le planning » et le rappel de l'accueil après une inscription sur place ou un forfait apparaissent. Dès qu'un tour est lancé ou un résultat saisi, les tours commencés et le déroulé (horaires, blocs) ne sont plus modifiables, et le bouton d'enregistrement devient « Valider et publier ».
4. Après la mise en ligne, sur un tournoi qui a un planning enregistré : onglet Planning → « Plus d'actions » → « Recalculer la suite du planning » → la fenêtre de confirmation indique les tours qui vont changer ; choisir « Annuler » (rien n'est écrit).

Rien à configurer côté serveur ni secret à ajouter : le recalcul se fait dans le navigateur du ou de la chargé·e, la base revérifie les tours commencés au moment d'enregistrer (« Un tour a commencé pendant le calcul : relancez le recalcul. »).

Rencontres entre catégories : migrations `20261225001400` (groupes de rencontre `play_groups` : chaque catégorie reçoit `play_group_id`, chaque rencontre et chaque tirage au sort aussi ; composition par `set_play_groups` ; planning, contrôles et classement par groupe) puis `20261225001500` (phase finale par unité de qualification : le groupe s'il est fusionné « Jusqu'à la fin », sinon la catégorie ; verrous de la phase finale et `public_finals` redéfinis avec la même signature). **Ordre impératif** :

1. Avant tout, noter le nombre de tableaux finaux : `select count(*) from public.final_brackets;`.
2. Appliquer `20261225001400` puis `20261225001500`, dans cet ordre, **avant la fusion** (table neuve, colonnes remplies pour l'existant, fonctions redéfinies avec la même signature : la version en ligne continue de fonctionner ; l'inverse non, la nouvelle version lit `play_groups` et `play_group_id`).
3. Vérifier les droits et la reprise de l'existant (chaque catégorie est seule dans son groupe, de même identifiant) :
   `select relrowsecurity from pg_class where oid = 'public.play_groups'::regclass;` → `true` ;
   `select has_function_privilege('authenticated', 'public.set_play_groups(uuid, jsonb, boolean)', 'execute');` → `true` (la base contrôle ensuite que l'appelant gère le tournoi) ;
   `select has_function_privilege('anon', 'public.set_play_groups(uuid, jsonb, boolean)', 'execute');` → `false` ;
   `select count(*) from public.tournament_categories where play_group_id is distinct from id;` → `0` ;
   `select count(*) from public.matches where play_group_id is distinct from category_id;` → `0` ;
   `select count(*) from public.play_groups where finals_merged;` → `0` (aucun groupe fusionné) ;
   `select count(*) from public.final_brackets;` → le nombre noté à l'étape 1 (inchangé).
4. Fusionner dans `main` (le déploiement est automatique) : la page Catégories affiche la section « Rencontres entre catégories » (« Regrouper », « Séparer », « Première phase seulement » / « Jusqu'à la fin ») ; le planning, la table de marque, le classement, la phase finale et l'écran géant raisonnent par groupe. Un tournoi sans groupe fusionné s'affiche à l'identique (aucun libellé de groupe ni badge de catégorie).
5. Après la mise en ligne : ouvrir l'onglet Catégories d'un tournoi → la section « Rencontres entre catégories » apparaît, chaque catégorie « Joue seule » ; ouvrir le classement public, le planning public et la phase finale d'un tournoi existant (publié, avec résultats) → affichage identique à avant la mise à jour. Ne rien regrouper sur un tournoi réel pour l'essai : regrouper des catégories dont le planning est enregistré le supprime (après confirmation).

Rien à configurer côté serveur ni secret à ajouter. Les groupes ne changent plus dès qu'un résultat est saisi ou un créneau lancé (« Le tournoi a commencé… ») ; l'option « Première phase seulement » / « Jusqu'à la fin » reste modifiable jusqu'à la qualification d'une catégorie du groupe.

Clôture du tournoi (module 6a) : migration `20261226001600` (gel du classement d'un tournoi « Terminé » ou « Archivé » par déclencheur sur `teams` : statut, bonus, changement de catégorie, suppression ; `_results_open` redéfinie avec la même signature ; correction avec motif `correct_closed_*` ; qualification nationale `national_qualifications`, `confirm_national_qualification`, `cancel_national_qualification`, lecture publique `public_national_qualifications`). **Ordre impératif** :

1. Appliquer la migration `20261226001600` **avant la fusion** (table neuve, déclencheurs qui ne touchent que les tournois terminés ou archivés, fonctions neuves, `_results_open` redéfinie à l'identique pour un tournoi en cours : la version en ligne continue de fonctionner ; l'inverse non, l'onglet « Résultats » et la page publique lisent la nouvelle table et la nouvelle fonction).
2. Vérifier les droits et l'état de départ :
   `select relrowsecurity from pg_class where oid = 'public.national_qualifications'::regclass;` → `true` ;
   `select has_table_privilege('anon', 'public.national_qualifications', 'select');` → `false` (motifs et auteurs ne sont jamais publics) ;
   fonctions d'écriture, réservées aux comptes connectés (la base contrôle ensuite que l'appelant est le chargé du tournoi ou l'architecte) :
   `select has_function_privilege('authenticated', 'public.correct_closed_match_result(uuid, int, jsonb, text)', 'execute');` → `true`, idem pour `public.correct_closed_final_period(uuid, int, int, int, text, text)`, `public.correct_closed_final_forfeit(uuid, uuid, text)`, `public.confirm_national_qualification(uuid, uuid, uuid, boolean, text)` et `public.cancel_national_qualification(uuid, uuid)` ;
   les mêmes avec `'anon'` → `false` ;
   `select has_function_privilege('anon', 'public.public_national_qualifications(text)', 'execute');` → `true` ;
   `select has_function_privilege('authenticated', 'public._closed_correction_check(uuid, text)', 'execute');` → `false` (idem pour `public._qualification_check(uuid)` et `public._closed_lock_team()`) ;
   `select count(*) from pg_trigger where tgname like 'teams_closed_lock%';` → `2` ;
   `select count(*) from public.national_qualifications;` → `0`.
3. Fusionner dans `main` (le déploiement est automatique) : le bouton « Terminer le tournoi / voir les résultats » (avec la liste de ce qui n'est pas terminé), l'onglet « Résultats » des tournois terminés (exports Résultats et Participants en Excel, palmarès PDF, qualification nationale, « Corriger un score ») et la page de résultats publique `/t/<slug>` des tournois terminés ou archivés apparaissent.
4. Après la mise en ligne, sans toucher à un tournoi réel en cours : ouvrir la page publique d'un tournoi déjà terminé ou archivé → podiums, classement final et scores (« Résultats incomplets » pour une catégorie non terminée) ; ouvrir son onglet « Résultats » → télécharger « Résultats (Excel) » ; un tournoi en cours s'affiche comme avant (onglet « Résultats » absent, adresse directe → page introuvable). Sur un tournoi terminé : modifier le bonus ou le statut d'une équipe est refusé (« Le tournoi est terminé : le classement ne peut plus changer… »).

Rien à configurer côté serveur ni secret à ajouter : résultats, exports, palmarès et propositions de qualification se calculent dans le navigateur. Terminer un tournoi grave son classement : seule la correction d'un score ou d'un forfait avec motif reste possible (onglet « Résultats », chargé ou architecte, mêmes verrous qu'en cours de tournoi, journal des corrections) ; ni 11 Story, ni bonus, ni cartes coachs. Une correction qui change l'équipe proposée ne modifie pas une qualifiée déjà confirmée : l'onglet signale « La proposition a changé depuis la confirmation ». Une correction de phase finale qui laisserait la rencontre sans vainqueur est refusée (la rencontre ne peut plus être terminée de nouveau) ; une rencontre gagnée par forfait ne se corrige que par le forfait. Dans `national_qualifications`, `designated = false` (proposition confirmée) est déclaré par le navigateur, qui calcule la proposition : la base ne vérifie pas que l'équipe était bien celle proposée (à ne pas traiter comme une proposition vérifiée dans les modules suivants). Un tournoi archivé garde sa page publique ; son onglet « Résultats » est en lecture seule (exports seulement). L'export Participants contient des données de mineur·es (avertissement avant téléchargement). Le public ne voit que les noms d'équipe des qualifiées confirmées, jamais de joueur·se, de motif ni d'auteur.

### Statistiques (module 6b)

Migrations `20261227001700` (titre fédéral TIPO : affiliation `tipo` acceptée pour les joueur·ses et les joueur·ses libres, sans numéro ; `_register_team` et `submit_free_agent` redéfinies avec la même signature), `20261227001800` (statistiques de participation, compteur de consultations `page_views`, familles d'ateliers) et `20261227001900` (journal du chrono `live_events` : `live_launch`, `live_launch_final`, `live_pause`, `live_resume`, `live_stop` et `live_set_delay` redéfinies avec la même signature, plus une ligne de journal ; déclencheur sur le statut du tournoi ; statistiques d'organisation). **Ordre impératif** :

1. Appliquer `20261227001700`, `20261227001800` puis `20261227001900`, dans cet ordre, **avant la fusion** (contrainte élargie, tables et fonctions neuves, fonctions existantes redéfinies à l'identique en dehors du journal : la version en ligne continue de fonctionner ; l'inverse non, la nouvelle version lit les nouvelles fonctions). Appliquer `20261227001900` **en dehors d'un jour de tournoi** (aucun chrono lancé ce jour-là) : une journée en cours au moment de la migration n'a pas le lancement de son premier créneau dans le journal, elle est sous-mesurée et l'onglet affiche « non disponible » pour sa durée réelle.
2. Vérifier les droits et l'état de départ :
   `select relrowsecurity from pg_class where oid = 'public.page_views'::regclass;` → `true`, idem pour `'public.live_events'::regclass` ;
   `select has_table_privilege('anon', 'public.page_views', 'select');` → `false`, idem pour `public.live_events` (comptes et journal : chargé du tournoi et architecte seulement) ;
   lectures du chargé, réservées aux comptes connectés (la base contrôle ensuite que l'appelant gère le tournoi) :
   `select has_function_privilege('authenticated', 'public.tournament_participation_stats(uuid)', 'execute');` → `true`, idem pour `public.tournament_page_views(uuid)` et `public.tournament_organisation_stats(uuid)` ;
   les mêmes avec `'anon'` → `false` ;
   lectures et compteur publics :
   `select has_function_privilege('anon', 'public.public_participation_stats(text)', 'execute');` → `true`, idem pour `public.record_page_view(text)` et `public.public_workshop_families(text)` ;
   fonctions internes, jamais appelables :
   `select has_function_privilege('authenticated', 'public._stat_participants(uuid)', 'execute');` → `false`, idem pour `public._stat_by_category(uuid)` et `public._live_event_status()` ;
   `select count(*) from public.page_views;` → `0` ; `select count(*) from public.live_events;` → `0`.
   TIPO (`20261227001700`) : `select conname from pg_constraint where conname in ('players_affiliation_check', 'free_agents_affiliation_check') and pg_get_constraintdef(oid) like '%''tipo''%';` → les 2 noms ;
   journal des changements de statut : `select count(*) from pg_trigger where tgname = 'tournaments_live_event_status' and tgrelid = 'public.tournaments'::regclass;` → `1`.
3. Fusionner dans `main` (le déploiement est automatique) : l'affiliation « TIPO » dans les formulaires d'inscription, l'import Excel et la fiche équipe ; la colonne « Licence / UFOPASS / TIPO » des exports Participants et Résultats (feuille des qualifiées) ; l'avertissement de qualification nationale (« N joueur·ses en TIPO : licence ou UFOPASS nécessaire pour la finale nationale. », sans bloquer la confirmation) ; l'onglet « Statistiques » du chargé (tous les statuts sauf brouillon, bouton « Bilan (PDF) ») et la page publique `/t/<slug>/statistiques` (lien « Statistiques »).
4. Après la mise en ligne, sans toucher à un tournoi réel : ouvrir l'onglet « Statistiques » d'un tournoi publié et noter « Consultations des pages publiques » ; ouvrir sa page publique une fois, puis recharger l'onglet → le total a augmenté de 1 ; un tournoi joué avant la mise à jour affiche « non disponible » pour la durée réelle de ses journées.

Rien à configurer côté serveur ni secret à ajouter : les comptes de participation sont faits par la base (totaux seulement, aucune donnée personnelle), le sport, l'organisation et le bilan PDF se calculent dans le navigateur. Règles à connaître :

- **Seuil public de 10** : la page publique ne montre la participation (comptes, catégories, âges, genre) que si le tournoi compte au moins 10 joueur·ses participant·es (équipes confirmées, présentes ou forfaits) ; en dessous, `public_participation_stats` renvoie `null` et la section est masquée (radar, rang et ateliers restent affichés). QPV/FRR, affiliation et droit à l'image ne sont jamais publics.
- **Journal du chrono** : la durée réelle des journées, les pauses et les retards ne sont mesurés que pour les tournois joués **après** l'application de `20261227001900` ; avant, le journal est vide et l'onglet affiche « non disponible ». De même, « dont après la fin du tournoi » (corrections) n'apparaît que pour un tournoi terminé après la migration. Une journée dont le journal ne porte pas le lancement de son premier créneau (journée en cours au moment de la migration) est affichée « non disponible » plutôt que sous-mesurée.
- **Membres du staff** (onglet, bloc « Saisie ») : nombre de personnes distinctes ayant ouvert un accès staff du tournoi, accès expirés compris, accès révoqués exclus.
- **Compteur de consultations** : +1 par ouverture d'une page publique (jour de Paris), sans cookie ni identifiant ; il démarre à la mise en ligne (aucun historique).
- **TIPO** : valable pour une étape départementale, pas pour la finale nationale (licence ou UFOPASS nécessaire) ; aucun numéro n'est enregistré (un numéro saisi est effacé). Le repère « Licences + UFOPASS : N / 250 » de l'onglet ne compte pas les TIPO.

### Module 6c (tournoi qualifiant, archivage, saison, doublons, badges)

Migrations `20261228002000` (option « tournoi qualifiant pour la finale nationale » : réglage `settings.nationalQualifier`, absent = qualifiant pour les tournois existants ; `_qualification_check` redéfinie avec la même signature, refus `NOT_NATIONAL_QUALIFIER` ; déclencheur `tournaments_national_qualifier_guard`, refus `QUALIFICATIONS_EXIST`), `20261228002100` (archivage manuel, automatique, suspendu et en lot ; lecture seule d'un tournoi archivé ; extension `pg_cron` et tâche nocturne `auto-archive-tournaments`), `20261228002200` (identité des personnes, table `person_links`, index `players_person_key_idx`, tableau de bord `season_stats` ; extensions `unaccent` et `fuzzystrmatch`) et `20261228002300` (personnes en double possible, décisions, badges de fidélité). **Ordre impératif** :

0. Vérifications préalables (avant toute migration) :
   `select extname, extnamespace::regnamespace from pg_extension where extname in ('unaccent', 'fuzzystrmatch');` → aucune ligne, ou le schéma `extensions` pour chacune. Si une extension est déjà installée dans un autre schéma (`public` par exemple), `create extension if not exists … with schema extensions` ne la déplace pas et les fonctions de `20261228002200` / `20261228002300` (qui appellent `extensions.unaccent` et `extensions.levenshtein`) échoueraient : ne pas appliquer, vérifier d'abord que rien d'autre ne l'utilise, puis la déplacer (`alter extension unaccent set schema extensions;`, idem `fuzzystrmatch`) et relancer la vérification.
   `20261228002200` crée l'index `players_person_key_idx` sans `concurrently` : les écritures sur `players` (inscriptions, imports, fiches) attendent pendant sa construction (quelques secondes). L'appliquer **en dehors des heures chargées** (aucun tournoi en cours, pas de période d'inscriptions intense).
1. Appliquer `20261228002000`, `20261228002100`, `20261228002200` puis `20261228002300`, dans cet ordre, **avant la fusion** (tables et fonctions neuves ; deux fonctions existantes redéfinies avec la même signature : `_qualification_check`, qui refuse en plus un tournoi non qualifiant, et `create_staff_token`, qui refuse en plus un tournoi archivé ; déclencheurs neufs de lecture seule des tournois archivés, sur `tournaments`, `tournament_categories`, `workshops`, `teams`, `players` et `schedules`, qui ne touchent que les tournois archivés : la version en ligne continue de fonctionner ; l'inverse non, la nouvelle version appelle les nouvelles fonctions). Les migrations activent elles-mêmes leurs extensions : `create extension if not exists pg_cron` (`20261228002100`), `create extension if not exists unaccent with schema extensions` et `create extension if not exists fuzzystrmatch with schema extensions` (`20261228002200`) ; les trois sont proposées par Supabase, rien à cocher d'avance. Si une migration échoue sur une extension (« extension … is not available », ou `pg_cron` non chargé), l'activer dans le tableau de bord Supabase (**Database → Extensions** : `pg_cron` ; `unaccent` et `fuzzystrmatch` dans le schéma `extensions`), puis relancer la migration : une migration en échec est annulée en entier (rien n'est appliqué) et peut être relancée une fois l'extension activée. Une migration **appliquée** ne doit jamais être rejouée.
   Dès la nuit suivante (02:00 UTC, soit 3 h ou 4 h à Paris), les tournois « Terminé » dont la fin prévue et la clôture datent de plus de 30 jours passent « Archivé », sauf s'ils sont suspendus (tournoi qualifiant dont une catégorie ayant des équipes classées n'a pas de qualifiée nationale confirmée). Un tournoi archivé ne se modifie plus (informations, réglages, catégories, ateliers, équipes, joueur·ses, planning, résultats) et ses accès staff sont révoqués. Pour ne rien archiver par surprise, lancer juste après `20261228002100` (avant 02:00 UTC) :
   `select id, name, public.archive_due_on(id), public.archive_suspended(id) from public.tournaments where status = 'finished' order by 3;`
   → chaque ligne dont la date est antérieure à aujourd'hui et la dernière colonne `false` sera archivée la nuit suivante (une ligne `true` est suspendue : elle apparaîtra dans la liste « Archivage suspendu »).
2. Vérifier les extensions, la tâche planifiée et l'état de départ :
   `select extname from pg_extension where extname in ('pg_cron', 'unaccent', 'fuzzystrmatch') order by extname;` → les 3 noms ;
   `select jobname, schedule, command from cron.job;` → une ligne `auto-archive-tournaments`, `0 2 * * *`, `select public.auto_archive_tournaments()` ;
   après une nuit : `select status, return_message, start_time from cron.job_run_details order by start_time desc limit 5;` → `succeeded` ;
   `select relrowsecurity from pg_class where oid = 'public.person_links'::regclass;` → `true` ; `select has_table_privilege('anon', 'public.person_links', 'select');` → `false`, et `select has_table_privilege('authenticated', 'public.person_links', 'insert');` → `false` (seules les fonctions de décision écrivent) ;
   `select count(*) from public.person_links;` → `0` ;
   `select count(*) from pg_indexes where indexname = 'players_person_key_idx';` → `1`.
3. Vérifier les droits des nouvelles fonctions (**anon : aucune**, à une exception près, ci-dessous) :
   réservées aux comptes connectés (la base contrôle ensuite le rôle et le périmètre de l'appelant) :
   `select has_function_privilege('authenticated', 'public.archive_tournament(uuid)', 'execute');` → `true`, idem pour `public.archive_tournaments(uuid[])`, `public.archive_suspended_list(uuid, uuid)`, `public.archive_due_on(uuid)`, `public.archive_suspended(uuid)`, `public.season_stats(uuid, uuid)`, `public.season_duplicate_candidates(uuid, uuid)`, `public.season_person_decisions(uuid, uuid)`, `public.decide_person_pair(uuid, uuid, boolean)`, `public.undo_person_pair(uuid, uuid)` et `public.tournament_player_badges(uuid)` ;
   les mêmes avec `'anon'` → `false` ;
   jamais appelables (tâche planifiée et fonctions internes) : `select has_function_privilege('authenticated', 'public.auto_archive_tournaments()', 'execute');` → `false`, idem avec `'anon'` et `'service_role'`, et idem (`authenticated`, `anon`) pour `public._archive_tournament(uuid)`, `public._person_ids(uuid[])`, `public._season_fiches(uuid, uuid)`, `public._season_scope_allowed(uuid, uuid)` et `public._can_see_player(uuid)` ;
   exception : `public._person_key(text, text, date)` et `public._person_name_key(text)` → `true` pour `'anon'` et `'authenticated'`. C'est voulu : l'index `players_person_key_idx` les évalue à chaque écriture d'un·e joueur·se ; ce sont des fonctions de calcul pur (mise en forme d'un nom), sans lecture de table.
4. Fusionner dans `main` (le déploiement est automatique) : question « Ce tournoi désigne-t-il l'équipe (ou les équipes) envoyée(s) à la finale nationale ? » à la création (obligatoire) et dans l'onglet « Infos » (modifiable jusqu'à l'archivage) ; bouton « Archiver le tournoi » et ligne « Archivage automatique le … » (ou « suspendu ») dans l'onglet « Résultats » d'un tournoi terminé ; page « Archivage suspendu » de l'administration (filtres comité et saison, « Archiver tous ces tournois ») ; page « Saison » (lien dans « Mon espace » : tableau de bord, export Excel, « Personnes en double possible ») ; badges de fidélité dans les onglets « Équipes » et « Inscriptions ».
5. Après la mise en ligne, sans toucher à un tournoi réel : ouvrir « Mon espace » → « Saison » (architecte : périmètre « National ») → les totaux s'affichent ; un tournoi existant reste qualifiant (onglet « Infos » : « Oui » coché) et garde sa section « Qualification nationale ».

Rien à configurer côté serveur ni secret à ajouter : totaux, doublons et badges sont calculés par la base, mise en forme et export Excel dans le navigateur. Règles à connaître :

- **Suspendre la tâche** (maintenance) : `select cron.unschedule('auto-archive-tournaments');` ; pour la remettre, rejouer la ligne `select cron.schedule(...)` de la migration `20261228002100`.
- **Aucun effacement de données personnelles n'est programmé** : ni l'archivage ni aucune tâche planifiée n'efface ou n'anonymise de joueur·se (en attente de la décision RGPD de l'UFOLEP, à traiter dans un module ultérieur). Les décisions « même personne » / « personnes différentes » ne modifient jamais les fiches.
- **Personnes reconnues** par nom + prénom + date de naissance (sans accents, majuscules, tirets ni espaces en trop), plus les décisions « C'est la même personne » : une faute de frappe fait compter deux personnes tant que la paire n'est pas décidée sur la page « Saison ».
- **Badges** : réservés à ceux qui gèrent le tournoi, jamais sur les pages publiques ni dans les exports.

### Modules 7 à 10 (visuels, plan du site, défis, didacticiel, corrections)

À appliquer **dans l'ordre, avant la fusion** (le contrôle de la mise en ligne liste celles qui manquent en production) :

| Migration | Contenu |
| --- | --- |
| `20261229002400` | Module 7, identité graphique : logo et nom de la structure organisatrice, affiche du tournoi ; le bucket `tournament-assets` accepte les PDF (10 Mo) ; suppression d'un tournoi tant qu'il n'a pas commencé. |
| `20261230002500` | Plan du site : même contrôle du chemin de l'image que pour les visuels. |
| `20261231002600` | Module 8, défis et badges : figement horaire des équipes retenues (tâche planifiée), retards et présences relevés au lancement des tours, trophées, lecture publique `public_gamification`. |
| `20270101002700` | Module 9 : mémoire du didacticiel (parcours vus par chaque compte). |
| `20270102002750` | Rencontre libre créée une seule fois par envoi, même si la table renvoie la saisie après une coupure de réseau. |
| `20270102002800` | Prénoms des éducateur·rices servis aux seules personnes du tournoi (chargé·e, architecte, staff rattaché) ; au plus 60 inscriptions par heure et par tournoi. |
| `20270102002850` | Limite d'envoi des e-mails de connexion et de création de compte (voir [section 5 bis](#5-bis-e-mails-de-connexion-et-de-création-de-compte)). Le secret `RATE_LIMIT_SALT`, déjà décrit à l'étape 6, doit être enregistré chez Cloudflare. |
| `20270102002900` | Bucket privé `backups` pour les sauvegardes de nuit (voir [Sauvegardes et restauration](#11-sauvegardes-et-restauration)). |

**Moment d'application** : appliquer la migration `20270102002800` juste avant la fusion, jamais le jour d'un tournoi (l'onglet Ateliers de la version en ligne a besoin de la nouvelle mise en ligne pour fonctionner après elle).

Vérifications après `20270102002900` :
`select id, public from storage.buckets where id = 'backups';` → `backups | false` ;
`select count(*) from pg_policies where schemaname = 'storage' and (coalesce(qual, '') || coalesce(with_check, '')) like '%backups%';` → `0` (aucune politique : seuls la clé de service et le tableau de bord Supabase y accèdent).

## 10. Secrets GitHub et mise en ligne automatique

### Secrets GitHub

Le dépôt est public : ses journaux d'exécution (onglet **Actions**) le sont aussi. Les valeurs secrètes sont rangées dans GitHub, jamais dans le code : **Settings > Secrets and variables > Actions > New repository secret**. Une fois enregistrée, une valeur ne se relit plus ; elle s'affiche `***` dans les journaux.

| Secret | Valeur | Utilisé par |
| --- | --- | --- |
| `CLOUDFLARE_API_TOKEN` | Jeton d'API Cloudflare (modèle « Edit Cloudflare Workers »). | Déploiement |
| `SUPABASE_DB_URL` | Chaîne de connexion PostgreSQL de production, voir ci-dessous. | Déploiement, Sauvegarde |
| `SUPABASE_URL` | `Project URL` du projet (`https://<ref>.supabase.co`). | Sauvegarde |
| `SUPABASE_SERVICE_ROLE_KEY` | Clé `service_role` / secret du projet (la même que chez Cloudflare). | Sauvegarde |

`SUPABASE_DB_URL` : dans Supabase, bouton **Connect** en haut du projet, onglet **Connection string**, mode **Session pooler**. Copiez la chaîne (`postgresql://postgres.<ref>:[YOUR-PASSWORD]@aws-….pooler.supabase.com:5432/postgres`) et remplacez `[YOUR-PASSWORD]` par le mot de passe de base de données (étape 1). Ne prenez ni « Direct connection » (injoignable depuis GitHub) ni « Transaction pooler » (port 6543, ne permet pas la sauvegarde). Si le mot de passe contient des caractères spéciaux (`@`, `:`, `/`, `#`, `%`…), le plus simple est d'en choisir un nouveau fait de lettres et de chiffres (**Project Settings > Database > Reset database password**) : seuls ces secrets et vos propres commandes l'utilisent, le site n'en a pas besoin.

Facultatif : la variable de dépôt `SITE_URL` (**Settings > Secrets and variables > Actions > Variables**) change l'adresse surveillée si le site déménage ; sans elle, la surveillance ouvre `https://ufostreet.ufolep-tournois-ufolep54.workers.dev`.

### Mise en ligne automatique

À chaque fusion dans `main` :

1. Le workflow **CI** vérifie le code (contrôles, base de données, parcours dans un navigateur).
2. S'il réussit, le workflow **Déploiement** démarre, sur le commit exact que la CI a vérifié. Sa première étape lit la liste des migrations appliquées en production (`supabase_migrations.schema_migrations`) et la compare aux fichiers de `supabase/migrations/`.
3. S'il en manque une, l'exécution s'arrête en rouge avec « Migrations à appliquer en production avant la mise en ligne : … » et **rien n'est publié**. Appliquez les migrations listées (section 9), puis relancez : **Actions > Déploiement > Run workflow** (branche `main`). Une version présente en production mais absente du dépôt donne seulement un avertissement.
4. Sinon, le site est construit et publié chez Cloudflare.

Si la CI échoue, rien n'est mis en ligne : corrigez, puis fusionnez de nouveau. Si plusieurs fusions se suivent, seule la plus récente est publiée. Pour relancer une mise en ligne sans nouvelle fusion : **Actions > Déploiement > Run workflow** (branche `main` seulement ; le contrôle des migrations est refait).

Réglage conseillé (une fois) : **Settings > Branches > Add branch ruleset** (ou « Branch protection rule ») sur `main`, avec **Require status checks to pass** et les vérifications `checks`, `db` et `e2e` du workflow CI. Une demande de fusion ne peut alors plus être fusionnée tant que la CI n'est pas verte.

Les jours de tournoi, ne fusionnez rien (voir « À ne pas faire ») : même vérifiée, une nouvelle version peut gêner les téléphones restés sur l'ancienne.

## 11. Sauvegardes et restauration

Chaque nuit à 03:17 UTC (4 h 17 à Paris en hiver, 5 h 17 en été), le workflow **Sauvegarde** copie la base de production : données du site (schéma `public`), comptes (`auth`) et liste des migrations appliquées. Le fichier `AAAA-MM-JJ.dump` (format `pg_dump` compressé) est rangé dans le bucket privé `backups` du même projet Supabase (Irlande). Les copies de plus de 14 jours sont effacées. Rien de la copie n'apparaît dans les journaux publics : seulement le nombre de tables et la taille du fichier.

Ce que la copie ne contient pas : les images (logos, affiches, plans de site du bucket `tournament-assets`), les réglages du tableau de bord Supabase (URL de redirection, e-mails, fournisseurs) et les secrets. Gardez les fichiers d'origine des visuels.

### Vérifier que les sauvegardes tournent

- **Actions > Sauvegarde** : la dernière exécution est verte. En cas d'échec d'une tâche planifiée, GitHub prévient par e-mail la dernière personne qui a modifié le fichier `backup.yml`.
- Supabase, **Storage > backups** : le fichier du jour est là. Sa taille figure aussi dans le journal (« Copie lisible : N tables, … »). L'offre gratuite limite un fichier à 50 Mo et le stockage total à 1 Go : le journal avertit au-delà de 40 Mo, et la sauvegarde échoue clairement au-delà de 50 Mo (il faudra alors une offre payante ou une autre destination).

### Lancer une sauvegarde à la main

**Actions > Sauvegarde > Run workflow**, branche `main`, **Run workflow**. Comptez 2 à 3 minutes. À faire avant chaque tournoi (la veille) et avant chaque mise à jour de la base (section 9). Relancée le même jour, elle remplace le fichier du jour.

### Restaurer

La restauration **remplace toutes les données** de la base visée (tournois, inscriptions, résultats, comptes) par celles de la copie, en une seule fois : si une erreur survient, la base n'est pas modifiée. Essayez toujours d'abord dans un projet de test.

Il faut : le dossier du projet sur l'ordinateur (commandes lancées à sa racine), **Docker** démarré (Docker Desktop sur Mac ou Windows ; le script utilise l'image officielle `postgres` de la version de la production) et un terminal Mac ou Linux (sous Windows : Git Bash ou WSL).

1. **Télécharger la copie** : Supabase, **Storage > backups**, cliquez sur le fichier (par ex. `2027-01-15.dump`) puis **Download**. Rangez-le hors du dossier du projet (par ex. dans `~/sauvegardes/`) : il contient des données personnelles. Effacez-le quand vous avez fini.
2. **Créer le projet de test** : nouveau projet Supabase (Ireland), par ex. « ufostreet-essai ». Envoyez-lui la structure de la base, puis revenez sur la production :

   ```bash
   pnpm supabase link --project-ref <ref-essai>
   pnpm supabase db push
   pnpm supabase link --project-ref <ref-production>
   ```

3. **Restaurer dans le projet de test** : relevez sa chaîne « Session pooler » (bouton **Connect**, comme pour `SUPABASE_DB_URL`, avec le mot de passe du projet de test), puis :

   ```bash
   export DB_URL='postgresql://postgres.<ref-essai>:<mot-de-passe>@aws-….pooler.supabase.com:5432/postgres'
   bash scripts/ops/restore.sh ~/sauvegardes/2027-01-15.dump
   ```

   Le script affiche la base visée (adresse et référence du projet, jamais le mot de passe) et demande de taper `RESTAURER`. Si la référence est celle de la production (`arzaaffnwzaxrkzmnkti`), il l'annonce en clair et demande de taper cette référence à la place. Il se termine par « Restauration terminée. ».
4. **Vérifier dans le projet de test** (**SQL Editor**) : `select count(*) from public.tournaments;`, `select count(*) from public.teams;` et `select count(*) from auth.users;` donnent les mêmes nombres que la production au jour de la copie ; dans **Table Editor**, ouvrez quelques tournois et équipes.
5. **En production** (seulement si c'est nécessaire, en dehors d'un tournoi, avec l'accord du porteur) :
   1. lancez d'abord une sauvegarde à la main : elle garde l'état actuel, pour pouvoir y revenir ;
   2. vérifiez que la copie date d'après la dernière migration appliquée (sinon restaurez-la d'abord dans le projet de test, après un `db push` au même niveau que la production) ;
   3. même commande qu'à l'étape 3 avec la chaîne « Session pooler » de la production dans `DB_URL` ; tapez `arzaaffnwzaxrkzmnkti` quand le script le demande ;
   4. ouvrez le site : les personnes connectées depuis la copie doivent se reconnecter ; les inscriptions et saisies faites après l'heure de la copie sont perdues.
6. **Nettoyer** : `unset DB_URL`, effacez le fichier téléchargé, et supprimez le projet de test (**Project Settings > General > Delete project**).

Si la restauration échoue sur une table ou une colonne inconnue, la copie et la base visée n'ont pas le même niveau de migrations : demandez de l'aide avant d'aller plus loin. Rien n'a été modifié.

## 12. Surveillance

Toutes les heures, le workflow **Surveillance** ouvre la page d'accueil et `<APP_URL>/api/sante`. Cette page lit la base de données et répond `{"ok":true}` (code 200) si tout va bien, `{"ok":false}` (code 503) si la base ne répond pas ; elle ne donne jamais d'autre détail. Chaque adresse a droit à trois essais espacés de 20 secondes avant de conclure à une panne.

En cas de panne, le workflow ouvre un ticket **« Site indisponible »** (onglet **Issues**) avec l'heure et le code HTTP de chaque page, ou ajoute un commentaire au ticket déjà ouvert. GitHub envoie alors un e-mail au propriétaire du dépôt : vérifiez une fois que vous recevez bien les notifications du dépôt (bouton **Watch** du dépôt sur « All Activity » ou « Participating and @mentions » + **Issues**, et **Settings > Notifications** de votre compte GitHub, e-mail activé). Quand le site répond de nouveau, le ticket est commenté puis fermé automatiquement.

Que faire en recevant l'alerte :

- **Code 503 sur `/api/sante`**, page d'accueil en 200 ou non : la base ne répond pas. Ouvrez le tableau de bord Supabase : projet en pause → [Projet en pause](#projet-en-pause) ; sinon page **Status** de Supabase (<https://status.supabase.com>).
- **Code 000, 5xx sur les deux pages** : le site lui-même ne répond pas. Tableau de bord Cloudflare > Workers & Pages > votre Worker > **Logs** ; page <https://www.cloudflarestatus.com>. Une mise en ligne récente (onglet **Actions**) peut être en cause.
- Pour vérifier à la main après correction : **Actions > Surveillance > Run workflow**.

La lecture horaire de la base par `/api/sante` compte comme une activité : elle empêche la mise en pause du projet Supabase gratuit.

**Attention** : GitHub suspend les tâches planifiées (Sauvegarde, Surveillance) d'un dépôt public sans aucune activité (commit, fusion) depuis 60 jours, après un e-mail d'avertissement. Pour les relancer : **Actions**, choisissez le workflow, bouton **Enable workflow**. Pendant la suspension, ni sauvegarde ni surveillance, et la base peut se mettre en pause.

## Projet en pause

Un projet Supabase gratuit est mis en pause après environ une semaine sans activité : le site entier ne répond plus (pages des tournois, connexion, saisie) et les tâches de nuit ne tournent pas. La [surveillance](#12-surveillance) lit la base toutes les heures, ce qui l'évite tant qu'elle tourne ; si elle est suspendue (voir ci-dessus), ouvrez le site et « Mon espace » au moins une fois par semaine, et toujours la semaine avant un tournoi (voir la [fiche jour J](jour-j.md)).

Pour relancer un projet en pause :

1. Connectez-vous sur <https://supabase.com/dashboard> et ouvrez le projet : il est marqué « Paused ».
2. Cliquez sur **Restore project** (ou « Resume ») et attendez la fin de la relance (quelques minutes).
3. Ouvrez le site et vérifiez qu'une page de tournoi s'affiche. Aucune donnée n'est perdue pendant la pause ; rien n'est à redéployer chez Cloudflare.
4. Les sauvegardes de nuit ont échoué pendant la pause : lancez une sauvegarde à la main (section 11). Le ticket « Site indisponible » se ferme seul à la prochaine surveillance réussie.

Une offre payante de Supabase supprime la mise en pause.

## À ne pas faire

- Ne jamais fusionner de changement dans `main` le jour d'un tournoi : chaque fusion vérifiée remet le site en ligne.
- Ne jamais fusionner une version qui attend une migration avant de l'avoir appliquée en production (la mise en ligne s'arrêterait, voir section 10).
- Ne jamais coller une chaîne de connexion, une clé ou le contenu d'une sauvegarde dans un ticket, un commentaire ou un journal : le dépôt est public.

- Ne jamais committer `.env.local`, `.dev.vars` ni aucun fichier contenant une clé.
- Ne jamais partager la clé `service_role` (ni par e-mail, ni dans une discussion, ni dans une capture d'écran) : elle donne accès à toutes les données. En cas de fuite, régénérez-la dans Supabase et refaites `wrangler secret put`.
- Ne jamais ajouter d'URL de redirection avec joker (`*`) dans Supabase : seule `<APP_URL>/auth/callback` exacte est autorisée.
- Ne jamais créer le projet Supabase hors de l'UE.
- Ne jamais préfixer par `NEXT_PUBLIC_` une valeur secrète : tout ce qui porte ce préfixe est visible par n'importe qui.
