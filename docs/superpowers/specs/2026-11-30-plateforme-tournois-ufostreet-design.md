# Plateforme de tournois UFOLEP — Document de conception

- Date : 2026-11-30
- Statut : validé le 2026-12-01 (avec amendements sur phases finales, données joueur·ses, statistiques)
- Première échéance réelle : événement UFOSTREET du Comité 54, avril 2027. **Les 6 modules doivent être opérationnels pour cette date [Décidé : « le plus complet tout de suite »].** Ordre de réalisation : modules 1 → 6, test de charge et répétition générale en mars 2027.
- Sources : échanges avec le porteur du projet ; *Livret Concept UFO STREET 2021* (règlement officiel UFOLEP) ; *Cahier des charges Sport Société UFOSTREET 2026-2027* (seuls les éléments touchant au tournoi sont repris ; l'accompagnement national des comités — financements, kits, dotations, partenariats, autodiagnostic — est hors périmètre **[Décidé]**)
- À venir (fournis plus tard par le porteur) : charte graphique UFOSTREET (couleurs, logos, polices)

Légende : **[Décidé]** = choix du porteur du projet. **[Proposition]** = choix de conception fait pour lui, modifiable.

---

## 1. Intention

Donner au réseau UFOLEP un outil en ligne, gratuit pour ses organisateurs, qui permet de **créer, piloter et restituer** des tournois sportifs — d'abord les événements UFOSTREET (multisports, cultures urbaines, public adolescent souvent en territoires prioritaires), puis à terme des tournois unisports et des tournois familles sans compétition, pour d'autres dispositifs UFOLEP.

Le Comité 54 l'utilise en premier. L'architecture doit permettre, sans refonte, que les ~100 comités créent chacun leurs tournois en parallèle et que l'outil soit un jour hébergé sous ufolep.org.

Principe directeur **[Décidé]** : une interface « simplissime » et attractive en façade ; une arrière-boutique (modèle de données, règles, sécurité) rigoureuse et complète.

## 2. Objectifs, non-objectifs, anti-objectifs

### Objectifs
1. Un chargé de tournoi accrédité crée un tournoi UFOSTREET complet (inscriptions, ateliers, rotations, finale) sans aide technique.
2. Le jour J, les résultats saisis apparaissent **en temps réel** chez tout le monde : téléphones des participants et spectateurs (sans compte), écran géant (mode présentateur).
3. Plusieurs centaines de personnes simultanées par tournoi, plusieurs tournois simultanés, sans dégradation.
4. Couvrir l'amont (création, inscriptions, planning), le pendant (rotation, scores, classement, chrono) et l'après (résultats, statistiques, exports, archives).
5. Gratuité pour l'échelle Comité 54.

### Non-objectifs (pour cette version)
- Mode hors connexion **[Décidé]** — le réseau mobile est disponible sur site.
- Application mobile native (store). C'est un site web responsive, installable en raccourci (PWA) **[Proposition]**.
- Paiement en ligne des inscriptions.
- Vérification automatique des publications Instagram (défi 11 Story) : la validation reste humaine.
- Paramétrage détaillé des tournois unisports et familles : le modèle doit les permettre, l'interface dédiée viendra plus tard **[Décidé]**.

### Anti-objectifs (échec même si « ça marche »)
- Un organisateur qui a besoin d'une formation ou d'un développeur pour monter son tournoi.
- Un classement faux ou incohérent affiché à l'écran géant devant des centaines de jeunes.
- Des données de mineurs exposées publiquement (noms complets, contacts, dates de naissance).
- Un outil qui ne peut pas sortir du Comité 54 sans réécriture.
- Des coûts d'hébergement qui apparaissent sans que le porteur l'ait décidé.

## 3. Contraintes

- **Coût** : gratuit à l'échelle Comité 54 ; coût maîtrisé et anticipé pour l'échelle nationale.
- **Charge** : centaines d'utilisateurs simultanés par tournoi ; dizaines de tournois simultanés à terme.
- **Appareils** : ordinateur prioritaire pour concepteurs/administrateurs ; mobile prioritaire pour participants et staff terrain ; grand écran (16:9) pour le mode présentateur.
- **Accès réservé au réseau UFOLEP** pour la création de tournois.
- **Identité visuelle** : couleurs imposées par le dispositif (UFOSTREET d'abord), non modifiables par le chargé de tournoi.
- **RGPD** : public majoritairement mineur → hébergement UE, minimisation des données, consentement parental.
- **Langue** : français. Écriture inclusive cohérente avec les documents UFOLEP (« animateur·rice ») **[Proposition]**.

## 4. Approches considérées

| | A. Next.js + Supabase (managé) | B. Serveur dédié Node + PostgreSQL + WebSocket | C. Firebase |
|---|---|---|---|
| Coût départ | Gratuit | 5–15 €/mois | Gratuit puis vite payant |
| Administration | Aucune | Mises à jour, sauvegardes, sécurité à assurer | Aucune |
| Temps réel | Supabase Realtime (staff/écran) + lecture publique en cache | Natif, à coder | Natif |
| Données relationnelles (classements, stats) | PostgreSQL | PostgreSQL | Mal adapté (NoSQL) |
| Migration ufolep.org | PostgreSQL standard, migrable vers B | Déjà la cible | Coûteuse (enfermement Google) |

**Retenu [Décidé] : A.** Raisons : seule option gratuite sans administration système, données relationnelles, et migration possible vers un hébergement propre (B) le jour du passage national.

Limites connues de A, à revérifier au déploiement :
- Offre gratuite Supabase : mise en pause après ~7 jours d'inactivité, base ~500 Mo, nombre de connexions temps réel limité (~200). → Les spectateurs n'utilisent **pas** de connexion temps réel (voir §9). Au passage national, offre payante (~25 $/mois).
- Vercel « Hobby » exclut l'usage commercial → privilégier **Cloudflare Pages/Workers** ou Netlify pour l'hébergement du front **[Proposition]**.

## 5. Acteurs, rôles et droits

Les rôles sont **rattachés à un périmètre** (plateforme, comité, tournoi) dès la V1, pour activer le rôle « responsable de comité » plus tard sans refonte **[Décidé : option B puis C]**.

| Rôle | Périmètre | Droits |
|---|---|---|
| **Architecte** (super-admin) | Plateforme | Tout, sans limite. Gère dispositifs, thèmes, catalogue d'activités officiel, comités, comptes, rôles. Valide les demandes d'accès (V1). Peut agir sur n'importe quel tournoi. Plusieurs architectes possibles **[Proposition]**. |
| **Responsable de comité** *(désactivé en V1, prévu)* | Comité | Valide les demandes d'accès de son comité, voit tous les tournois de son comité. |
| **Chargé·e de tournoi** | Comité (crée) / Tournoi (gère) | Crée des tournois dans son comité, avec le thème imposé par le dispositif. Paramètre toutes les fonctions. Invite et gère son staff. Peut nommer des co-organisateurs sur un tournoi **[Proposition]**. |
| **Staff** | Tournoi (éventuellement restreint à des ateliers) | Fonctions précises attribuées par le chargé : saisie des résultats (tous ateliers ou ateliers désignés), table de marque (correction, pilotage chrono et écran géant), gestion des inscriptions sur place. |
| **Public** (participants, spectateurs) | Tournoi | Lecture seule, **sans compte** : planning, feuille de route de son équipe, scores, classement, statistiques. |

### Obtention de l'accès chargé de tournoi [Décidé : B]
1. La personne remplit un formulaire de demande : nom, e-mail, comité (liste), fonction, message.
2. Elle confirme son e-mail (lien).
3. L'architecte reçoit la demande (liste + notification e-mail), valide ou refuse en un clic.
4. À la validation, le compte est actif avec le rôle « chargé de tournoi » sur ce comité.

Plus tard (C) : la validation est déléguée au responsable du comité concerné ; l'architecte garde la main.

### Accès staff — sans compte [Décidé]
Le staff **ne crée aucun compte** (ni e-mail, ni mot de passe). Le chargé de tournoi génère, pour chaque membre ou pour un atelier, un **lien / QR code d'accès staff** : rôle (saisie des scores, table de marque, accueil-inscriptions), ateliers concernés, validité (par défaut : le jour du tournoi). La personne scanne, saisit son prénom, et accède immédiatement à ses fonctions.
- Technique **[Proposition]** : le lien porte un jeton secret à usage limité ; à l'ouverture, une **session anonyme** Supabase est créée en arrière-plan et reçoit le rôle `staff` sur ce tournoi (et ces ateliers). Toute saisie reste tracée (prénom saisi + jeton utilisé).
- Le chargé voit la liste des accès actifs, peut en **révoquer** un à tout moment (la session perd ses droits immédiatement) ; tous expirent automatiquement à la fin de validité.
- Pas d'accès aux données personnelles des joueur·ses pour le staff (voir §7).

### Authentification [Proposition]
Supabase Auth : e-mail + mot de passe et lien magique. Sécurité d'accès appliquée **dans la base** (Row Level Security PostgreSQL) en plus de l'application, pour qu'une faille d'interface ne suffise jamais à lire ou modifier les données d'un autre comité.

## 6. Dispositifs et thèmes

- Un **dispositif** (UFOSTREET d'abord) définit : nom, logo, palette de couleurs, typographies, catalogue d'activités/défis par défaut, barèmes par défaut, gabarit de tournoi par défaut.
- Le thème est appliqué via des variables de design (couleurs, polices, logo), **sans code spécifique par dispositif** : ajouter un dispositif = saisir sa charte dans l'administration architecte.
- Le chargé de tournoi **ne modifie pas** les couleurs **[Décidé]**. Il peut ajouter visuel/bannière de l'événement et logos partenaires **[Proposition]**.
- En attendant la charte UFOSTREET : thème provisoire neutre, remplacé à réception.

## 7. Modèle de domaine

Entités principales (noms indicatifs) :

- **Dispositif** — thème, catalogue par défaut.
- **Comité** — numéro, nom, département/région. Les 100+ comités sont pré-chargés **[Proposition]**.
- **Utilisateur**, **Attribution de rôle** (utilisateur, rôle, périmètre).
- **Demande d'accès** — statut (en attente / validée / refusée), traçabilité.
- **Tournoi** — comité, dispositif, nom, type d'événement (RDV UFOSTREET, finale départementale/régionale, autre), date(s), lieu, statut (brouillon → inscriptions ouvertes → inscriptions closes → en cours → terminé → archivé), visibilité, lien public (slug + QR).
- **Saison** — saison sportive (ex. 2026-2027, septembre → août). Elle porte les années de naissance de chaque catégorie, mises à jour chaque saison par l'architecte.
- **Catégorie** — un tournoi peut comporter plusieurs catégories, chacune avec ses équipes et son classement. Catégories officielles UFOSTREET 2026-2027 (cahier des charges) **[Décidé]** :
  - 11-14 ans « possiblement mixte » (nés 2013-2016) ;
  - 15-17 ans « possiblement mixte » (nés 2010-2012) ;
  - 11-14 ans féminin (nées 2013-2016) ;
  - 15-17 ans féminin (nées 2010-2012).
  Le chargé de tournoi coche celles qu'il organise ; il peut créer des catégories libres pour d'autres formats. À l'inscription, l'outil **contrôle l'année de naissance** de chaque joueur·se par rapport à la catégorie et, pour une catégorie féminine, le genre (qui devient alors obligatoire) ; un écart produit un avertissement que le chargé peut lever (dérogation tracée) **[Proposition]**. Les catégories **peuvent partager les mêmes ateliers et créneaux** : le générateur planifie alors toutes les catégories ensemble (un atelier = une rencontre par créneau, toutes catégories confondues). Deux équipes de catégories différentes ne se rencontrent jamais.
- **Équipe** — nom, catégorie, structure d'origine, quartier (QPV/ZRR), référent·e adulte, joueur·ses, statut (pré-inscrite, confirmée, présente, forfait), points de bonus reportés.
- **Joueur·se** **[Décidé]** — nom, prénom, date de naissance, adresse postale (numéro, voie, code postal, ville), genre (optionnel **[Proposition]**, obligatoire en catégorie féminine), autorisation parentale (oui/non), **autorisation de droit à l'image** (oui/non — le cahier des charges demande d'être en règle ; les équipes sans autorisation sont signalées au staff photo/vidéo) **[Proposition]**, **affiliation UFOLEP** : licence (n°), UFOPASS, ou aucune (le cahier des charges compte les participant·es licencié·es/UFOPASS) **[Proposition]**. Saisie d'adresse **avec suggestions au fil de la frappe** via l'API Adresse de l'État (Base Adresse Nationale, gratuite, sans clé) ; saisie libre toujours possible si l'adresse n'est pas trouvée. Ces données ne sont visibles que du chargé de tournoi (et de l'architecte) — jamais du staff par défaut, jamais du public. Seuls le prénom et l'initiale du nom peuvent apparaître dans l'outil côté staff (ex. pointage) **[Proposition]**.
- **Famille d'activité** — les 5 familles UFOSTREET : Classique, Sport‑Citoyenneté, Cultures Urbaines, Freestyle Imposé, Rupture (+ 11 Story Insta traité comme défi parallèle).
- **Activité / Défi** — appartient à une famille ; catalogue officiel (géré par l'architecte) + activités personnalisées créées par un comité **[Décidé]** (réutilisables dans ses tournois suivants).
- **Atelier (station)** — instance physique d'un défi dans un tournoi : nom, défi, emplacement sur le plan, animateur·rices affecté·es.
- **Plan du site** — image importée par le chargé, sur laquelle il place les ateliers par repères cliquables **[Proposition]**.
- **Phase** — préliminaire (rotation), rupture, parallèle (11 Story), finale (play-off). Ordonnées dans un déroulé.
- **Créneau (rotation)** — numéro, heure de début, durée.
- **Rencontre** — créneau, atelier, équipes (2, parfois plus), mode (affrontement / coopération / classement collectif), résultat, statut (prévue, en cours, saisie, validée, corrigée).
- **Barème** — règle de points attachée à un défi (voir §8).
- **Évènement de score** (journal) — qui a saisi/corrigé quoi, quand. Le classement se recalcule à partir des résultats validés ; le journal n'est jamais effacé.

Le modèle est **générique** (tournoi → phases → rencontres → barème) pour accueillir unisports (poules, élimination directe, barème 3/1/0) et familles (pas de classement) plus tard.

## 8. Moteur de barème

Chaque défi porte un barème paramétrable. Types nécessaires pour UFOSTREET (issus du livret) :

| Type de barème | Règle par défaut UFOSTREET | Utilisé par |
|---|---|---|
| Affrontement V/N/D | V = 4, N = 2, D = 2 | Classiques (Foot à 5, Basket 3c3, Panna), Sport‑Citoyenneté, Cultures urbaines, Freestyle |
| Coopération | réussite : 4 chacune ; échec : 2 chacune | Cultures urbaines, Freestyle (mode coop) |
| Gagnant(s) / perdant(s) | gagnant(s) 3, autres 0 | Rupture 1c1, Agilité, Parkour/Workout |
| Classement collectif | 1er 6, 2e 4, 3e 3, autres 2 | Rupture « Talent UFO STREET » |
| Contrat rempli / non rempli | 6 / 0 | 11 Story Insta |
| Bonus fixe | +2 par RDV qualificatif (cumul 0/2/4) | Report vers une finale départementale |
| Score cumulé (play-off) | les points/buts de chaque période s'additionnent | Demi-finales et finale |

- Les valeurs sont **modifiables** par le chargé de tournoi pour son tournoi ; les valeurs par défaut viennent du dispositif.
- Le **score du match** (ex. 4–2) est saisi pour l'affichage et les statistiques ; les **points de classement** sont dérivés par le barème. Les règles internes à chaque sport (buts doubles, pénalités de fautes) ne sont pas modélisées : elles servent sur le terrain à déterminer le score **[Proposition]**.
- En cas d'égalité sur un défi, le livret prévoit que toutes les équipes à égalité gagnent le maximum de points pour certains formats : géré par l'option « égalité = victoire pour tous » sur le barème.
- **Composition du classement préliminaire** (livret : « tous les défis rapportent des points qui s'accumulent ») : points des rotations + défis rupture + 11 Story + bonus reportés.
- **Classement final [Décidé : phase finale optionnelle]** : si le chargé n'a pas retenu de phase finale, le classement final **est** le classement préliminaire. Sinon, les places décidées par la phase finale (voir module 5) priment, les autres places suivent le classement préliminaire.
- Le barème V = 4 / N = 2 / D = 2 (nul = défaite) est **conforme au livret** : la défaite rapporte des points de participation, volonté pédagogique.
- **Forfait** : points attribués à l'équipe forfait réglables par tournoi (défaut 0) ; l'adversaire reçoit les points d'une victoire.
- **Départage au classement général** : non défini dans le livret ni le cahier des charges. Critères disponibles, ordre choisi par le chargé : points, différence de buts/points marqués, buts/points marqués, nombre de victoires, confrontation directe, points des défis classiques, tirage au sort par la table de marque. Défaut **[Proposition]** = celui du Comité 54 en 2026 : points → différence → marqués → tirage au sort.
- Constat : le Comité 54 utilisait en 2026 V = 4 / N = 2 / **D = 1** / forfait = 0 et +4 au gagnant d'une rupture, différent du livret (D = 2, rupture 3). D'où l'importance de barèmes entièrement réglables par tournoi ; les valeurs du livret restent les défauts du dispositif, modifiables par l'architecte.

## 9. Temps réel et tenue en charge

- **Écritures** (staff, table de marque) : directement en base, via fonctions serveur qui valident les droits et recalculent le classement.
- **Lectures publiques** (téléphones sans compte) : à chaque validation de résultat, le serveur **publie un instantané JSON versionné** du tournoi (classement, derniers résultats, planning, chrono). Les téléphones l'interrogent avec requête conditionnelle (ETag → réponse « 304 non modifié » de quelques octets si rien n'a changé), ralentissent en arrière-plan et s'arrêtent quand l'onglet est masqué. Aucune requête publique n'atteint la base ni ne déclenche une fonction serveur.
  - **Phase 1 — Comité 54 [Décidé]** : rafraîchissement **toutes les 10 s**, **≈ 100 téléphones simultanés**, **offre gratuite, sans domaine personnalisé**. L'instantané est déposé dans un espace de fichiers public Supabase Storage (servi par son CDN, `Cache-Control` court). Ordre de grandeur : 100 × 1 req/10 s × 6 h ≈ 216 k requêtes/jour, majoritairement des 304 → quelques centaines de Mo de trafic par événement, dans l'offre gratuite. Délai d'apparition d'un résultat : ≤ ~10–15 s.
  - **Phase 2 — domaine ligue54.org [Décidé, date à venir]** : sous-domaine (ex. `ufostreet.ligue54.org`) géré via Cloudflare ; l'instantané est servi par le cache Cloudflare (gratuit, illimité), ce qui permet de revenir à ~5 s et à plusieurs centaines de téléphones.
  - **Échelle nationale** : même mécanisme, budget hébergement à décider.
  - La fréquence de rafraîchissement est un **réglage de plateforme** modifiable par l'architecte sans redéploiement. Décision appelée à évoluer.
- **Écran géant et table de marque** : abonnement temps réel instantané (Supabase Realtime) — peu de connexions.
- **Chronomètre central** : l'heure de fin du créneau est stockée côté serveur ; chaque écran calcule le compte à rebours localement (pas de flux continu). Démarrer / mettre en pause / décaler le déroulé depuis la table de marque recale tous les écrans.
- Cible de charge phase 1 : 100 lecteurs simultanés (test à 300 pour la marge), 1–3 tournois simultanés, gratuit. Phase 2 / nationale : 500 lecteurs par tournoi, 20 tournois simultanés. Test de charge obligatoire avant avril 2027.

## 10. Modules fonctionnels

### Module 1 — Socle
- Comptes, authentification, rôles à périmètre, Row Level Security.
- Demande d'accès chargé de tournoi + validation architecte (option B).
- Administration architecte : comptes, rôles, comités, dispositifs/thèmes, catalogue officiel d'activités et barèmes par défaut.
- Thème dynamique par dispositif.
- Journal d'audit des actions sensibles (attribution de rôles, validations, corrections de score).

### Module 2 — Création et paramétrage du tournoi, inscriptions
- Assistant de création en étapes (simple), avec réglages avancés repliés :
  infos générales → catégories → défis/ateliers (choix dans le catalogue, ou création d'activité personnalisée) → barèmes → format (préliminaire, ruptures, 11 Story, finale) → inscriptions → staff → publication.
- **Choix libre des familles et des ateliers [Décidé]** : le chargé sélectionne les familles et les ateliers qu'il veut, sans minimum ni maximum imposé, même si la répartition est déséquilibrée. L'outil affiche **à titre indicatif** la répartition suggérée par le livret (annexe A) pour son nombre d'équipes — une suggestion, jamais un blocage ni un avertissement.
- Valeurs réglementaires proposées par défaut, toutes modifiables : durée de défi 10 min (règlement : ≥ 8 min), ruptures (règlement : 2 pour un RDV, 4 pour une finale), demi-finales 2 × 6 min, finale 4 périodes.
- **Atelier** = activité + **terrain / emplacement** (libellé libre, ex. « Terrain A ») + **éducateur·rices** (prénoms) — repris tels quels sur les documents imprimés.
- **Inscriptions en amont** **[Décidé]** : formulaire public (lien/QR), rempli par le·la **référent·e adulte de l'équipe** pour toute l'équipe **[Proposition]**, champs paramétrables, plafond d'équipes, liste d'attente, date de clôture, autorisation parentale, validation par l'organisateur.
- **Inscriptions sur place** **[Décidé]** : saisie rapide par le staff le jour J ; pointage de présence des équipes pré-inscrites ; gestion des forfaits avant génération du planning.
- Duplication d'un tournoi existant comme modèle.

### Module 3 — Rotations, planning, plan du site
- **Générateur de rotations** pour la phase préliminaire. Contraintes, par ordre de priorité :
  1. chaque équipe passe au moins une fois sur chaque atelier en rotation ; si le nombre de tours dépasse le nombre d'ateliers, les passages supplémentaires sont **répartis équitablement** (écart d'au plus 1 passage entre ateliers pour une même équipe) ;
  2. une équipe ne joue qu'une rencontre par créneau ;
  3. chaque atelier accueille au plus une rencontre par créneau ;
  4. éviter de rencontrer deux fois le même adversaire ;
  5. équilibrer les temps morts (équipes au repos) ;
  6. limiter les déplacements entre ateliers éloignés (si distances renseignées) — facultatif.
  Entrées : équipes, ateliers, **nombre de tours** (proposé par défaut = nombre d'ateliers, modifiable — ex. Lunéville 2026 : 16 équipes, 8 ateliers, **12 tours**), heure de début, durée d'un tour (temps de changement inclus, ex. 12 min), pauses insérées après un tour donné (ruptures, goûter/récompenses, shows). L'heure de fin en découle ; si elle dépasse une heure de fin souhaitée, l'outil l'indique et propose de réduire la durée des tours ou le nombre de tours **[Proposition]**.
  **Cas de référence** : la matrice réelle Lunéville 2026 (`docs/references/rotation-luneville-2026-16-equipes-8-ateliers-12-tours.json` — numéros d'équipes uniquement) respecte : chaque équipe joue à chaque tour, 1 à 2 passages par atelier, **aucun adversaire rencontré deux fois** (96 rencontres distinctes). Le générateur doit produire des rotations au moins aussi bonnes sur ce cas et sur les tailles 8, 10, 12, 14 équipes.
  Nombre d'équipes impair → une équipe au repos par créneau ou rencontre à trois sur un défi compatible, au choix du chargé.
- Les phases rupture et 11 Story s'insèrent dans le déroulé (horaires).
- **Temps forts non compétitifs** dans le déroulé : shows (Street Workout, DJ, danse hip-hop, freestyle foot/basket, rap, double dutch), inauguration / temps protocolaire, pauses. Ils figurent au planning, sur l'écran géant (« À suivre ») et sur les téléphones, sans points **[Proposition, d'après le cahier des charges]**.
- **Modèles de rotation prêts à l'emploi** : le cahier des charges mentionne des modèles fédéraux ; le générateur doit au minimum produire des rotations équivalentes, et les modèles fournis par le porteur serviront de cas de test.
- **Ajustement manuel** du planning après génération (glisser-déposer, échange d'équipes), avec détection de conflits.
- **Plan du site** : import d'une image, placement des ateliers.
- **Feuille de route par équipe** : page publique (sans compte) listant, créneau par créneau, l'heure, l'atelier (avec position sur le plan) et l'adversaire ; « prochaine station » mise en avant ; QR code par équipe imprimable.
- **Documents PDF [Décidé]**, générés en un clic et imprimables (A4) :
  - **Feuille de rotation par équipe** : en-tête (événement, date, lieu, nom et numéro d'équipe, catégorie), puis tour par tour : n° de tour, horaire, **terrain**, activité, **adversaire** ; pauses (rupture, goûter, show) intercalées ; QR code vers la page publique de l'équipe. Un PDF regroupant toutes les équipes (une page par équipe) ou une équipe à la fois.
  - **Fiche par atelier** : en-tête (atelier, terrain, éducateur·rices, barème rappelé), puis tour par tour : n° de tour, horaire, **équipe A contre équipe B**, et cases vides pour noter le score à la main (secours papier) ; pauses intercalées.
  - Planning global (grille tours × ateliers, comme l'onglet « Rotations globales » utilisé par le Comité 54).
  - Fiche d'inscription papier d'équipe (secours, à rendre à la table de marque).

### Module 4 — Jour J : saisie, classement, présentateur, chrono
- **Saisie mobile staff** : l'animateur·rice voit ses rencontres du créneau en cours ; saisit le score ou le résultat (V/N/D, réussite coop, classement) en quelques touches ; validation.
- **Table de marque** : vue de toutes les rencontres du créneau (saisies / manquantes), correction de tout résultat (motif obligatoire, tracé), saisie centralisée possible.
- Qui peut saisir (table seule, ou animateur·rices par atelier) est **paramétré par le chargé** **[Proposition validée en principe]**.
- **Classement en direct** recalculé à chaque validation, par catégorie.
- **Mode présentateur** plein écran : classement, derniers résultats, prochain évènement, chrono de rotation, défilement automatique entre vues ; piloté depuis la table de marque (ex. afficher une annonce, lancer le podium).
- **Chronomètre de rotation** central affiché partout ; alerte « changement de station » visuelle (et sonore optionnelle sur l'écran géant).
- Gestion des imprévus : retard (décaler tous les créneaux suivants), forfait en cours de journée (rencontres concernées marquées forfait, points selon règle paramétrable), atelier fermé.
- Défi 11 Story : case « contrat rempli » par équipe, saisie par la table de marque avant l'heure limite.

### Module 5 — Phase finale (optionnelle)
À la création du tournoi, le chargé répond à : **« Y aura-t-il une phase finale ? »** **[Décidé]** Choix principaux proposés :

| Choix | Qualifiés | Rencontres |
|---|---|---|
| **Aucune** — classement seul | — | Le classement préliminaire est le classement final. |
| **Finale seule** | 2 premiers | 1 finale |
| **Demi-finales + finale** (défaut UFOSTREET, règlement fédéral) | 4 premiers | 1–4, 2–3, puis finale ; petite finale en option |
| **Quarts + demi-finales + finale** | 8 premiers | tableau à élimination directe ; matchs de classement 5–8 en option |
| **Tableau complet** | toutes les équipes | élimination directe, exemptions automatiques si nombre non puissance de 2 |
| **Matchs de classement pour tous** | toutes les équipes | 1er contre 2e, 3e contre 4e, 5e contre 6e… chaque équipe joue un dernier match qui fixe sa place |
| **Poule finale** | N premiers (choisi) | mini-championnat entre qualifiés, points selon le barème choisi |
| **Personnalisé** | choisi | le chargé compose ses tours (nombre de qualifiés, appariements, tours) |

- Réglages communs : nombre de qualifiés, appariements (selon le classement 1–4/2–3, ou tirage au sort), petite finale oui/non, durée et **composition de chaque rencontre en périodes** (activité par période, règle de points de la période).
- Gabarits UFOSTREET pré-remplis : demi-finales 2 périodes ≥ 6 min (Foot/Foot, Basket/Foot ou Workout‑Parkour/Foot) ; finale 4 périodes — Panna 3 min (1 pt), match urbain surprise (1 pt), Basket 3c3 (1 pt par panier), Foot à 5 (buts) ; score cumulé.
- Égalité en fin de rencontre : règle de départage choisie (mort subite / tirs au but, prolongation, meilleur classement préliminaire).
- Saisie période par période, score cumulé en direct sur l'écran géant.
- Le choix peut être modifié jusqu'au lancement de la phase finale ; une phase finale peut aussi être ajoutée le jour J.
- Bonus de points qualificatifs (0/2/4) importés ou saisis par équipe pour les finales départementales.
- Rappel du cahier des charges : le classement général (somme de tous les défis) est établi **avant** les demi-finales/finale.

### Module 6 — Après-tournoi
- Page de résultats publique permanente : podium, classement final, tous les scores.
- **Visualisation radar [Décidé : intéressant, à préciser]** : graphique en toile d'araignée pour visualiser un profil. Par défaut **[Proposition]** : radar **par équipe**, un axe par famille d'activités (points obtenus rapportés au maximum possible). Radar **par joueur·se** : nécessite des données individuelles (voir §14).
- Statistiques **[Décidé : le plus complet possible ; liste ci-dessous = Proposition]**, affichables en direct pendant le tournoi et figées à la fin :
  - **Sportives — équipes** : points, rang et **évolution du rang rotation après rotation** (graphique), V/N/D, points par famille de défi, meilleure attaque / défense (buts, paniers), plus large victoire, série de victoires, taux de réussite en coopération, résultats rupture et 11 Story, parcours en phase finale.
  - **Sportives — défis/ateliers** : nombre de rencontres, score moyen, part de nuls, taux de réussite des défis coopération, défi le plus disputé (écarts les plus faibles).
  - **Participation** : équipes et joueur·ses inscrits, **pré-inscrits vs présents (taux de présence)**, inscrits en amont vs sur place, forfaits, **répartition par âge** (tranches et moyenne, depuis la date de naissance), filles/garçons et **part de mixité des équipes**, structures d'origine, **origine géographique** (communes, codes postaux, part en QPV/ZRR — croisement adresse / quartiers prioritaires si la base officielle est disponible), première participation vs équipes déjà venues, **nombre de licencié·es UFOLEP et de UFOPASS** (avec repère du seuil de 250 participant·es cité au cahier des charges), autorisations droit à l'image.
  - **Organisation** : durée prévue vs réelle, retard cumulé, nombre de corrections de score, nombre de membres du staff, rencontres saisies par atelier.
  - **Audience** : nombre de consultations de la page publique et pic de connexions simultanées (compteur interne, sans traceur publicitaire).
  - **Saison / comité / national** : tournois, équipes, joueur·ses cumulés, fidélisation d'un RDV à l'autre, comparaison entre événements, carte des participants.
  - Toutes les statistiques personnelles sont **agrégées** ; aucune donnée nominative dans les statistiques publiques.
- Exports : CSV/Excel des résultats et des participants, PDF du palmarès.
- **Qualification nationale** : le cahier des charges autorise **une équipe qualifiée par tournoi et par catégorie** pour la finale nationale. L'outil propose l'équipe classée 1re de chaque catégorie, le chargé confirme (ou désigne une autre équipe en cas de désistement, motif tracé) ; export de la liste des qualifiées avec leur effectif (repère : 8 jeunes + 1 accompagnateur·rice pris en charge au national).
- Archivage : le tournoi passe en lecture seule ; données personnelles des mineurs purgées ou anonymisées après une durée paramétrable (par défaut 12 mois) **[Proposition]**.
- Tableau de bord comité / architecte : nombre de tournois, d'équipes, de participants, sur une saison.

## 11. Sécurité et RGPD

- Hébergement des données dans l'UE (région Supabase Francfort ou Paris).
- Pages publiques : nom d'équipe, scores, classement — **jamais** de nom complet, contact, adresse ou date de naissance de joueur·se.
- Données personnelles des joueur·ses (nom, date de naissance, adresse) **[Décidé]** : accès restreint au chargé de tournoi et à l'architecte (RLS), jamais dans les instantanés publics ni les journaux ; exports nominatifs tracés. Seul l'appel de suggestion d'adresse sort vers l'API Adresse de l'État (texte saisi uniquement, sans nom).
- Autorisation parentale **[Proposition, à faire valider par le référent RGPD UFOLEP]** : le·la référent·e adulte atteste, pour chaque joueur·se mineur·e, détenir l'autorisation écrite du responsable légal (case par joueur·se + attestation globale horodatée). Pas de dépôt de document dans l'outil en V1 (moins de données sensibles stockées). Mentions légales et politique de confidentialité à fournir.
- Droits appliqués en base (RLS) ; chaque correction de score et attribution de rôle tracée.
- Pages publiques non indexées par défaut (option par tournoi) **[Proposition]**.
- Sauvegardes : celles de l'hébergeur + export manuel du tournoi par le chargé.

## 12. Technique retenue

- **Front + serveur** : Next.js (TypeScript), interface responsive, PWA installable.
- **Données, comptes, temps réel, fichiers** : Supabase (PostgreSQL, Auth, Realtime, Storage), région UE.
- **Hébergement front** : Cloudflare Pages/Workers ou Netlify (offre gratuite compatible association) **[Proposition]**.
- **Tests** : unitaires (barème, classement, générateur de rotations — cœur métier, couverture exhaustive), intégration (droits RLS), bout-en-bout (parcours création → jour J), test de charge.
- **Portabilité** : la logique métier (barème, rotations, classement) est isolée dans un module indépendant du fournisseur, pour la migration vers un hébergement ufolep.org.
- Dépôt : `mwcompta/ufolep-ufostreet`.

## 13. Ce qui reste au constructeur

- Choix des bibliothèques d'interface, de formulaires, de PDF, de glisser-déposer.
- Algorithme exact du générateur de rotations (contraintes et priorités ci-dessus imposées).
- Structure précise des tables et politiques RLS.
- Fournisseur d'e-mails transactionnels (offre gratuite).
- Découpage fin de chaque module en tâches (un plan par module).

## 14. En attente du porteur

- (Reçu 2026-12-02) **Charte graphique** : logos UFOSTREET / UFO STREET LEAGUE en noir et en blanc, signature « Fais vivre le ballon ». Pas de palette officielle fournie : thème UFOSTREET posé **[Proposition]** = noir #111111 / blanc, jaune #FFD400 (secondaire, repris des cartes coachs), rouge #E4002B (accent), titres en Bebas Neue (proche du lettrage des logos), texte en Inter. Les logos sont téléversés par l'architecte depuis l'administration (versions allégées ≤ 1 Mo).
- (Reçu 2026-12-02) **Cartes coachs [Décidé]** — à intégrer au module 4 :
  - chaque équipe dispose d'**une carte de chaque type** pour toute la journée ; une carte se joue **au début d'une rencontre** (avant le coup d'envoi) et n'est plus utilisable ensuite ;
  - **CHEH −1** : un·e joueur·se de l'équipe adverse est exclu·e de la rencontre ;
  - **Duel des coachs** : pierre-feuille-ciseaux entre coachs en 3 points gagnants ; le coach vainqueur fait **commencer son équipe avec 1 point** dans la rencontre ;
  - **Double point** : les **points de classement** de la rencontre sont **doublés en cas de victoire** de l'équipe qui l'a jouée (sans effet en cas de nul ou de défaite).
  - L'outil : saisie de la carte jouée par le staff/table de marque au démarrage de la rencontre, cartes restantes visibles par équipe, effet appliqué automatiquement au score (Duel : +1 au score de départ) et au classement (Double point), mention sur l'écran géant. Option du tournoi : cartes coachs activées ou non.
- **Radar joueur·se [Décidé : reporté]** : reprendre l'exemple du cahier des charges et l'enrichir dans un esprit « jeu vidéo » (fiche compétences / statistiques type carte de joueur). Non développé pour l'instant ; à concevoir quand des données individuelles seront saisies.

## 15. Idées pour plus tard

- **Championnat / UFOSTREET LEAGUE** : relier plusieurs RDV d'une même saison (classement cumulé, report automatique des bonus 0/2/4 vers la finale départementale). Non paramétré en V1 **[Décidé]** ; le modèle (saison, comité, équipes) le permet.
- Tournois unisports et tournois familles sans classement (§1).

## 16. Retours du porteur après essai du module 2 (2026-12-03)

**[Décidé]** sauf mention **[Proposition]**.

1. **Identité UFOSTREET sur tout le site** : dès la page d'accueil, ambiance UFOSTREET (photos des documents UFOLEP, logo, fond gris texturé, noir / blanc / jaune, titres « street »), et le même style tout au long de l'expérience (administration plus sobre). Les photos d'accueil sont des réglages du **dispositif** (téléversées par l'architecte, stockées dans le bucket du dispositif, jamais dans le dépôt de code) **[Proposition]**.
2. Libellé du type d'événement : « Événement UFOSTREET » (au lieu de « Rendez-vous UFOSTREET »).
3. Onglet Ateliers : lignes visuellement distinctes, bouton « Ajouter » nommant l'activité ; durée modifiable par atelier et **« appliquer à tous les ateliers »**.
4. Onglet Format : les réglages de la phase finale se mettent à jour instantanément selon le choix ; les champs sans objet sont grisés et non modifiables.
5. Tous les éléments cliquables affichent le curseur « main ».
6. Inscriptions : minimum de joueur·ses par équipe pré-rempli à **5**.
7. **QPV / ZRR automatiques** : la question est retirée de l'inscription d'équipe. Chaque joueur·se est situé·e à partir de son adresse (coordonnées et code commune fournis par l'API Adresse) : **QPV** par croisement avec les périmètres officiels des quartiers prioritaires, **ZRR** par la liste officielle des communes (ZRR devenues « France Ruralités Revitalisation » en 2024) **[Proposition]**. Adresse saisie sans suggestion → « inconnu ». Visible dans les statistiques du chargé et de l'architecte, jamais publiquement.
8. **Excel des équipes** : bouton « Télécharger le modèle » → fichier **vierge** reprenant la structure du questionnaire (colonnes, listes déroulantes, consignes), **sans aucune donnée d'équipe** ; bouton « Importer » → contrôle complet (mêmes règles que le formulaire), compte rendu ligne par ligne avant enregistrement, puis création des équipes (confirmées). Le chargé atteste détenir les autorisations parentales au moment de l'import. Fichier lu et généré dans le navigateur, validé côté serveur **[Proposition]**.
9. **Accès staff « Staff complet »** : un seul lien donnant tous les droits staff (accueil, saisie des scores, table de marque).
10. **Lien et QR staff réaffichables** depuis la liste des accès : le lien est conservé **chiffré** (AES-GCM, clé connue du seul serveur du site, secret Cloudflare `STAFF_TOKEN_KEY`) en plus de son empreinte ; une fuite de la base seule ne suffit pas à le lire **[Proposition]**.
11. Rôles staff : description des droits affichée sous la liste et mise à jour selon le rôle choisi.
12. **Inscription individuelle** : la page d'inscription demande d'abord « Inscrire une équipe complète » ou « M'inscrire seul·e et jouer avec d'autres ». Le formulaire individuel reprend les champs d'un·e joueur·se (+ contact d'un responsable légal pour un·e mineur·e, attestation). **Composition des équipes [Décidé : B]** : l'outil propose automatiquement des équipes à partir des joueur·ses seul·es d'une même catégorie (taille = minimum du tournoi, reste réparti), le chargé ajuste puis valide ; les équipes créées sont confirmées et nommées « Équipe libre 1, 2… » (renommables).
13. Principe général : complet pour l'expert, simple pour le débutant — pré-remplir au maximum, guider par couleurs et aides (comme l'encart « Avant d'ouvrir les inscriptions »).

## 17. Module 7 — Identité graphique (fait)

**Fait** (2026-12-26). Spécification : `2026-12-25-module-7-identite-graphique-design.md` (même dossier) ; maquettes de référence : `module-7-maquettes/`. Bandeau de logos UFOLEP / UFOLEP 54 / structure sur toutes les pages, boîte à outils « urbaine », pages refaites, bas de page, PDF et Excel aux couleurs, badges de fidélité animés, logo de structure, affiche et suppression de tournoi.

Demande d'origine du porteur (2026-12-24) : un module à part, consacré à l'esthétique et au graphisme, pour que tout le site « transpire » les logos et les couleurs de l'UFOLEP et d'UFOSTREET.
- Périmètre : tous les documents (PDF, exports, bilans) et toutes les pages, publiques comme architecte et chargé de tournoi.
- Jugé « gros morceau » par le porteur : conception (brainstorming, spécification, plan) à mener séparément, une fois le module 6c terminé.
- Points de départ connus : charte reçue le 2026-12-02 (§14), retour n° 1 du 2026-12-03 (§16), thème par dispositif (§5), logos téléversés par l'architecte.

## 18. Module 8 — Gamification (fait)

**Fait** (2026-12-27). Spécification : `2026-12-26-module-8-gamification-design.md` (même dossier). Défis d'équipe et collectifs calculés depuis les données déjà saisies, trophées enregistrés à la clôture avec leur rareté, badges de fidélité publics par équipe (sans nom), carte d'équipe PNG, barre d'avancement, vue « Défis du tournoi » et animations sur l'écran géant.

Demande d'origine du porteur (2026-12-25) : un module à part consacré à la gamification.

Axes d'amélioration notés, pas faits (spec module 8 § 2) :
- **Radar individuel / fiche de joueur·se** (§14) : il faudrait que chaque responsable de terrain identifie les joueur·ses ; le terrain n'y est pas prêt.
- **Pronostics du public** : podium de chaque groupe, pronostiqué avant le tournoi.

## 19. Module 9 — Documents, didacticiel et aide (fait)

**Fait** (2026-12-27). Spécification : `2026-12-27-module-9-documents-didacticiel-aide-design.md` (même dossier). Document technique (PDF) et présentation pour les financeurs et partenaires (PowerPoint), fabriqués à l'avance et téléchargeables depuis la page « Documents » de l'administration ; didacticiel en trois parcours (découverte, administration, premier tournoi), mémorisé par compte et rejouable ; page « Aide » des chargé·es de tournoi, classée selon les onglets du tournoi, avec recherche.

Demande d'origine du porteur (2026-12-27) : un document téléchargeable depuis l'espace architecte qui répertorie tout ce qui constitue le site, lisible par n'importe qui ; une présentation pour d'éventuels financeurs et partenaires ; un didacticiel rapide avec un bouton pour le passer ; une aide pour les chargé·es de tournoi.

**À chaque module qui change le site**, régénérer les documents (`pnpm documents:captures`, puis `pnpm documents:technique` et `pnpm documents:presentation`) et déposer les fichiers produits.

## Annexe A — Répartition des défis en rotation (livret, phase préliminaire)

| Équipes | Défis en rotation (total min.) | Classique | Sport‑Citoyenneté | Cultures urbaines | Freestyle imposé | Rupture | 11 Story |
|---|---|---|---|---|---|---|---|
| 6 | 4 | 1 | 1 | 1 | 1 | 2 au choix | en parallèle |
| 8 | 4 | 1 | 1 | 1 | 1 | 2 au choix | en parallèle |
| 10 | 5 | 2 | 1 | 1 | 1 | 2 au choix | en parallèle |
| 12 | 6 | 2 | 2 | 1 | 1 | 3 au choix | en parallèle |
| 14 | 7 | 2 | 2 | 2 | 1 | 3 au choix | en parallèle |
| 16 | 8 | 3 | 2 | 2 | 1 | 4 | en parallèle |
| 18 | 9 | 3 | 3 | 2 | 1 | 4 | en parallèle |
| 20 | 10 | 4 | 3 | 2 | 1 | 4 | en parallèle |
| 22 | 11 | 4 | 3 | 3 | 1 | 4 | en parallèle |
| 24 | 12 | 4 | 4 | 3 | 1 | 4 | en parallèle |
| 26–32 | 13 | 5 | 4 | 3 | 1 | 4 | en parallèle |
| 40–46 | 15 | 6 | 4 | 4 | 1 | 4 | en parallèle |
| 48 | 18 | 6 | 5 | 5 | 2 | 4 | en parallèle |
| 52 | 20 | 7 | 6 | 5 | 2 | 4 | en parallèle |
| 56 | 22 | 8 | 6 | 6 | 2 | 4 | en parallèle |
| 60 | 24 | 10 | 7 | 7 | 2 | 4 | en parallèle |

Poids indicatifs dans le livret : classique 35 %, sport‑citoyenneté 30 %, cultures urbaines 30 %, réseaux sociaux 5 %. Les tailles non listées (7, 9, 33–39…) prennent la ligne inférieure la plus proche ; le chargé peut ajuster **[Proposition]**. Le règlement de chaque défi (familles, formats pédagogiques, liste officielle des cultures urbaines, freestyle imposé par trimestre, 11 thèmes Story, 4 types de rupture) est repris du livret dans le catalogue officiel initial.
