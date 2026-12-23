# Rencontres entre catégories

Date : 2026-12-23. Spécification générale : `2026-11-30-plateforme-tournois-ufostreet-design.md`. S'appuie sur le module 3 (catégories, assistant et génération du planning, catégories par jour), le module 4a (résultats, classement, tirages d'égalité), le module 4b (table de marque, écran, chrono), le module 5 (qualification et phase finale) et le recalcul de la suite du planning.

Mentions : **[Décidé]** = validé par le porteur ; **[Proposition]** = choix du concepteur, modifiable par le constructeur sans changer ce qui est livré.

## 1. Intention

Quand une catégorie a peu d'équipes (2 équipes en Féminine pour 10 en Mixte, par exemple), ses équipes jouent presque toujours les mêmes adversaires, ou restent au repos. L'organisateur veut pouvoir faire jouer plusieurs catégories ensemble, pour enrichir le tournoi, tout en voyant au classement à quelle catégorie appartient chaque équipe **[Décidé]**.

La fusion est un choix d'organisation, qui dépend du nombre de joueurs et des volontés des organisateurs : le créateur choisit librement quelles catégories vont ensemble, toutes les combinaisons étant possibles (3 catégories : 2 fusionnées et 1 seule, par exemple) **[Décidé]**. Il choisit aussi si la fusion vaut pour la première phase seulement ou jusqu'à la fin, phase finale comprise **[Décidé]**.

Succès : un tournoi avec 2 équipes en Féminine et 10 en Mixte, Féminine et Mixte fusionnées, produit un planning où les 12 équipes se rencontrent, un classement unique de 12 lignes avec la catégorie de chaque équipe visible, et — selon le choix — un tableau final à 12 ou une phase finale par catégorie.

## 2. Buts, non-buts, anti-buts

Buts :
- Composer des **groupes de rencontre** : chaque catégorie appartient à un groupe ; par défaut chaque catégorie est seule dans le sien **[Décidé]**.
- Pour chaque groupe de plusieurs catégories, une option « Première phase seulement » / « Jusqu'à la fin » **[Décidé]**.
- Dans un groupe, les équipes se rencontrent sans distinction de catégorie **[Décidé]**.
- Classement : un tableau par groupe, avec la catégorie de chaque équipe visible **[Décidé]** ; filtre par catégorie **[Proposition validée]**.
- « Jusqu'à la fin » : qualification, tableau final et podium par groupe — un seul podium, pas de classement par catégorie **[Décidé]**.
- « Première phase seulement » : phase finale par catégorie, les qualifiés étant pris dans l'ordre du classement du groupe filtré par catégorie **[Proposition validée]**.

Non-buts :
- Donner une préférence aux rencontres entre équipes d'une même catégorie dans un groupe : la fusion est sans distinction.
- Classement final par catégorie en mode « jusqu'à la fin » **[Décidé : un podium par groupe suffit]**.
- Barème ou règles propres à une catégorie : le barème dépend de l'atelier, pas de la catégorie (inchangé).
- Changer les inscriptions, les limites de places ou les règles d'âge et de genre des catégories.

Anti-buts :
- Changer quoi que ce soit pour un tournoi sans fusion : avec chaque catégorie seule dans son groupe, plannings, classements, tableaux finaux et écrans sont identiques à aujourd'hui, et les tournois existants restent valides sans reprise de données à la main.
- Perdre la catégorie d'origine d'une équipe (elle sert au badge, aux inscriptions et à la phase finale par catégorie).
- Une rencontre ou un tableau « marqué » d'une catégorie qui contient des équipes d'une autre (approche B écartée, § 4).
- Garder un planning dont les rencontres ne correspondent plus aux groupes : changer les groupes vide le planning (§ 5.1).

## 3. Contraintes

- Cloudflare Workers : 10 ms de calcul par requête. Génération dans le Web Worker du navigateur (inchangé).
- Migrations déjà en production jamais modifiées. Une nouvelle migration peut remplacer (`create or replace`) des fonctions existantes ; les tournois existants doivent rester valides après migration (chaque catégorie dans son propre groupe).
- Conventions de la base : RLS partout ; `revoke all` puis `grant` explicite ; fonctions `security definer set search_path = ''` ; erreurs P0001 dont le message est un code traduit dans `src/lib/tournaments/errors.ts` ; journal d'audit sans donnée personnelle.
- Mobile d'abord pour la composition des groupes et le classement.

## 4. Approches

- **A. Un vrai groupe de rencontre en base (retenue)** **[Décidé]**. Les catégories pointent vers un groupe ; rencontres, tirages d'égalité et tableaux finaux sont rattachés à l'unité de jeu (le groupe, ou la catégorie en mode « première phase seulement » pour la phase finale). Tout ce qui raisonne par catégorie raisonne par groupe. Notion explicite partout ; le plus de code touché.
- **B. Le groupe représenté par une catégorie de tête** (écartée). Moins de schéma, mais une rencontre « Mixte » contient des équipes de Féminine et chaque filtre par catégorie (planning d'équipe, pages publiques, PDF) devient faux sans correction au cas par cas.
- **C. Une catégorie fusionnée fabriquée** (écartée). Les équipes y sont déplacées : on perd la catégorie d'origine.

## 5. Comportement

### 5.1 Composer les groupes

Sur la page Catégories du tournoi, une section « Rencontres entre catégories » **[Proposition validée]** :
- Liste des groupes ; par défaut une catégorie par groupe. L'organisateur regroupe des catégories (toutes combinaisons) et en sépare.
- Pour chaque groupe d'au moins 2 catégories : choix « Première phase seulement » ou « Jusqu'à la fin » (défaut **[Proposition]** : « Première phase seulement », qui garde une phase finale par catégorie comme aujourd'hui).
- Le nom affiché d'un groupe est la liste de ses catégories (« Mixte + Féminine ») **[Proposition]**.
- La composition des groupes est libre tant qu'aucun planning n'est enregistré **[Proposition validée]**. Une fois un planning enregistré, elle reste modifiable tant qu'aucun résultat n'est saisi et qu'aucun créneau n'est lancé ; après confirmation (« Le planning enregistré sera supprimé : il faudra le régénérer »), la modification vide le planning (rencontres, brouillon et version publiée) dans la même opération **[Proposition : choix du concepteur]**. Ensuite, refus.
- Le choix « Première phase seulement » / « Jusqu'à la fin » ne touche pas la première phase : il reste modifiable jusqu'à la qualification d'une catégorie du groupe, comme le format de phase finale aujourd'hui **[Proposition : choix du concepteur]**.
- Un groupe ne peut pas être modifié si une de ses catégories est qualifiée pour la phase finale (déjà couvert par la règle précédente en pratique).

### 5.2 Planning

- Le générateur traite chaque groupe comme une unité de jeu : les équipes de toutes ses catégories se rencontrent, sans distinction **[Décidé]**. Critères inchangés (ateliers visités, écarts de passage, adversaires à éviter, répétitions, repos).
- Ruptures : une rupture rassemble les équipes du groupe **[Proposition validée]**.
- Catégories par jour : le choix porte sur le groupe ; les catégories d'un groupe jouent les mêmes jours **[Proposition validée]**. L'assistant présente les groupes ; la base refuse une journée qui contient une partie seulement d'un groupe.
- Contrôles en base (enregistrement, recalcul de la suite, rencontres libres de la table) : une rencontre est rattachée à un groupe et n'admet que des équipes des catégories de ce groupe. Le code `SCHEDULE_CATEGORY_MIX` garde son sens (équipe hors du groupe de la rencontre) ; son texte est ajusté si besoin.
- Capacité, avertissements (« équipe seule dans sa catégorie ») : calculés par groupe. Une équipe seule dans sa catégorie mais dans un groupe de plusieurs équipes n'est plus seule.
- Recalcul de la suite du planning : par groupe ; « catégorie qualifiée » devient « unité qualifiée » (§ 5.4).
- Planning public, planning d'équipe, PDF, QR, écran : chaque rencontre affiche le groupe ; chaque équipe garde le badge de sa catégorie **[Proposition]**.

### 5.3 Classement

- Un classement par groupe : points et repos calculés sur toutes les rencontres du groupe (barème et règle de repos inchangés).
- Chaque ligne porte un badge de la catégorie de l'équipe, de couleur stable par catégorie **[Proposition validée]**.
- Filtre par catégorie : il masque les autres lignes et renumérote les rangs dans la catégorie (1re équipe de Féminine, 2e…), sans changer les points **[Proposition validée]**.
- Départage et tirage au sort d'égalité : par groupe (le tirage existant est rattaché au groupe).
- Pages concernées : classement public, table de marque, écran du direct, finale publique.

### 5.4 Phase finale

- **« Jusqu'à la fin »** : l'unité de qualification est le groupe. Qualification depuis le classement du groupe, un tableau final par groupe, un podium par groupe ; les équipes y portent le badge de leur catégorie **[Décidé]**.
- **« Première phase seulement »** (et catégorie seule) : l'unité de qualification est la catégorie, comme aujourd'hui. Les qualifiés sont pris dans l'ordre du classement du groupe filtré par catégorie ; rang préliminaire = rang dans la catégorie **[Proposition validée]**. Le tirage d'égalité du groupe s'applique.
- Format de phase finale (format, nombre de qualifiés, appariement) : un seul réglage pour tout le tournoi, appliqué à chaque unité de qualification — groupe en mode « jusqu'à la fin », catégorie sinon **[Décidé]**. Conséquence assumée : un groupe fusionné jusqu'à la fin qualifie le même nombre d'équipes qu'une catégorie seule, quelle que soit la catégorie de ces équipes ; la page Format le rappelle **[Proposition]**.
- « Unité qualifiée » remplace « catégorie qualifiée » partout où ce verrou existe (classement figé, recalcul de la suite, ruptures figées). En mode « première phase seulement », qualifier une catégorie fige le classement du groupe pour les équipes de cette catégorie ; le constructeur choisit la règle la plus simple qui garantit que les rangs des qualifiés ne bougent plus **[Proposition]** (par exemple : on ne peut qualifier qu'une fois toutes les rencontres du groupe réglées, ce qui fige le groupe entier).

### 5.5 Tournois existants

À la migration, chaque catégorie existante reçoit son propre groupe (ou l'équivalent « catégorie seule »), et chaque rencontre, tirage d'égalité et tableau final existant est rattaché à l'unité correspondante. Rien ne change à l'affichage pour ces tournois.

## 6. Laissé au constructeur

- Le schéma exact (table des groupes, colonne sur les catégories, colonnes sur `matches`, `tie_draws`, `final_brackets`, `final_matches`, `schedule_days`), tant que § 5.5 tient et que le sens d'une ligne n'est jamais ambigu.
- Le découpage en tâches, l'ordre des migrations et la façon de remplacer les fonctions de production concernées (`save_schedule`, `save_schedule_rest`, `create_free_match`, fonctions de qualification et de phase finale, lectures publiques).
- La présentation de la composition des groupes (glisser-déposer, cases, menus), mobile d'abord.
- Les couleurs des badges.
