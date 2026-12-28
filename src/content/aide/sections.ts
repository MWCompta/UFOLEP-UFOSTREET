/**
 * Contenu de la page Aide (`/espace/aide`, spec module 9 § 7), pour les chargé·es de tournoi.
 *
 * À REVOIR À CHAQUE MODULE qui change le site : le comportement réel fait foi. Chaque phrase a été
 * vérifiée dans le code (messages de `src/lib/tournaments/errors.ts`, étapes de
 * `src/lib/tournaments/preparation.ts`, statuts de `src/domain/tournament/status.ts`, pages des
 * onglets) ; les intitulés entre « » sont copiés de l'interface. Aucun secret, aucune adresse, aucune
 * valeur de réglage.
 *
 * Sections : mêmes titres et même ordre que les onglets du tournoi (`TournamentTabs`), plus
 * « Avant de commencer », « Le jour J » et « Après le tournoi ». L'id d'une section d'onglet est le
 * segment d'adresse de l'onglet (lien « Aide » de la barre d'onglets).
 */

export type HelpSectionId =
  | "avant"
  | "infos"
  | "categories"
  | "ateliers"
  | "format"
  | "inscriptions"
  | "equipes"
  | "planning"
  | "plan"
  | "staff"
  | "jour-j"
  | "statistiques"
  | "resultats"
  | "apres";

export type HelpSection = {
  id: HelpSectionId;
  title: string;
  intro: string;
  blockers: string[];
  faq: { q: string; a: string }[];
  /** Fiche à suivre dans l'ordre (section « Le jour J » : reprise de `docs/jour-j.md`). */
  checklist?: { title: string; steps: { title: string; items: string[] }[] };
};

export const HELP_SECTIONS: HelpSection[] = [
  {
    id: "avant",
    title: "Avant de commencer",
    intro:
      "Pour organiser un tournoi, il faut un compte validé avec le rôle de chargé·e de tournoi. Votre tableau de bord « Mon espace » rassemble ensuite vos tournois et ce qu'il reste à faire.",
    blockers: [
      "Tant que votre demande d'accès n'est pas validée par l'administrateur de la plateforme, vous ne pouvez ni créer ni ouvrir de tournoi.",
      "La préparation suit un ordre : Catégories, Ateliers, Format, Inscriptions, puis Planning publié. La ligne « Préparation » en haut de chaque tournoi indique où vous en êtes (par exemple « Préparation · 3 / 5 »).",
    ],
    faq: [
      {
        q: "Comment obtenir un accès ?",
        a: "Faites une demande depuis la page « Demande d'accès » : créez votre compte, indiquez votre fonction et votre comité. L'administrateur de la plateforme valide la demande et vous attribue un rôle. En attendant, « Mon espace » affiche « Votre demande d'accès est en attente de validation. »",
      },
      {
        q: "Quelle différence entre chargé·e de tournoi et responsable de comité ?",
        a: "Le ou la chargé·e de tournoi crée et prépare ses tournois, puis les pilote le jour J. Le ou la responsable de comité suit la saison de son comité (bouton « Tableau de saison ») sans gérer les tournois au quotidien.",
      },
      {
        q: "Comment créer mon premier tournoi ?",
        a: "Dans « Mon espace », cliquez sur « Créer un tournoi ». Renseignez l'événement, les dates et le lieu, les visuels si vous en avez, et répondez à la question de la finale nationale, puis « Créer le tournoi ». Le tournoi est créé en « Brouillon » : il n'est pas encore visible du public.",
      },
      {
        q: "Puis-je repartir d'un tournoi existant ?",
        a: "Oui : sur la carte d'un tournoi, ouvrez « Dupliquer », donnez un nouveau nom et de nouvelles dates. La copie reprend les informations, les réglages, le format, les catégories et les ateliers, mais ni les équipes ni le planning. Elle démarre en « Brouillon ».",
      },
      {
        q: "Où voir ce qu'il me reste à faire ?",
        a: "Le bloc « À faire maintenant » de « Mon espace » liste les tâches de tous vos tournois, avec un lien direct vers l'onglet concerné. Les filtres « À venir », « Terminés » et « Archivés » trient vos tournois.",
      },
      {
        q: "Le message « Aucune saison courante n'est définie » apparaît à la création.",
        a: "La saison en cours n'a pas été ouverte sur la plateforme. Ce réglage dépend de l'administrateur : contactez-le.",
      },
    ],
  },
  {
    id: "infos",
    title: "Infos",
    intro:
      "L'onglet Infos regroupe le statut du tournoi, son lien public, ses informations (nom, dates, lieu, description) et ses visuels.",
    blockers: [
      "Le statut suit un sens : « Brouillon », « Inscriptions ouvertes » ou « Inscriptions closes », « En cours », « Terminé », puis « Archivé ». On ne revient jamais en arrière une fois le tournoi « En cours ».",
      "Un tournoi en « Brouillon » n'est pas visible du public et n'accepte aucune équipe.",
      "Un tournoi qui a commencé ne peut plus être supprimé : « Ce tournoi a commencé : il ne peut plus être supprimé. Vous pouvez l'archiver. »",
    ],
    faq: [
      {
        q: "Comment rendre le tournoi visible du public ?",
        a: "Cliquez sur « Passer à « Inscriptions ouvertes » ». Le lien public du tournoi devient alors visible ; en « Brouillon », il ne l'est pas encore.",
      },
      {
        q: "Je veux arrêter les inscriptions en ligne.",
        a: "Cliquez sur « Passer à « Inscriptions closes » ». Vous pouvez les rouvrir tant que le tournoi n'a pas démarré.",
      },
      {
        q: "Comment démarrer le tournoi ?",
        a: "Le plus sûr est le bouton « Démarrer le tournoi » de l'onglet Planning : il n'apparaît que lorsque le planning publié est à jour. Le passage à « En cours » depuis l'onglet Infos ne vérifie pas le planning, et la saisie des résultats reste fermée tant qu'aucun planning à jour n'est publié.",
      },
      {
        q: "Comment terminer le tournoi ?",
        a: "Quand le tournoi est « En cours », cliquez sur « Terminer le tournoi / voir les résultats ». Un panneau liste ce qui n'a pas été joué ; rien n'est bloquant. Confirmez avec « Terminer le tournoi ».",
      },
      {
        q: "Qu'est-ce que la question sur la finale nationale ?",
        a: "Répondez « Oui » si ce tournoi désigne l'équipe (ou les équipes) envoyée(s) à la finale nationale ; « Non » pour un tournoi intermédiaire qui qualifie seulement pour une finale départementale. La réponse ne peut plus passer à « Non » une fois une qualification nationale confirmée.",
      },
      {
        q: "Comment ajouter un logo ou une affiche ?",
        a: "Dans la rubrique « Visuels » de l'onglet Infos (facultative). Si l'envoi a échoué à la création, un message propose de réessayer à cet endroit.",
      },
      {
        q: "Comment supprimer un tournoi créé par erreur ?",
        a: "En bas de l'onglet Infos, « Zone sensible » : « Supprimer le tournoi », retapez son nom puis « Supprimer définitivement ». C'est possible tant que le tournoi n'a pas commencé ; les équipes inscrites ne sont pas prévenues automatiquement.",
      },
    ],
  },
  {
    id: "categories",
    title: "Catégories",
    intro:
      "Les catégories répartissent les équipes par âge et par genre. Cochez celles de la saison ou créez une catégorie libre ; vous pouvez aussi faire se rencontrer plusieurs catégories.",
    blockers: [
      "Sans catégorie, aucune équipe ne peut s'inscrire et le planning ne se génère pas.",
      "« Impossible de supprimer une catégorie qui contient des équipes ou qui est utilisée dans le planning. »",
      "Changer les groupes de rencontre alors qu'un planning est enregistré le supprime : il faudra le régénérer.",
    ],
    faq: [
      {
        q: "Comment choisir les catégories ?",
        a: "Dans « Catégories de la saison », cochez les catégories voulues puis « Enregistrer la sélection ». Elles apparaissent dans « Catégories du tournoi ».",
      },
      {
        q: "La catégorie dont j'ai besoin n'existe pas.",
        a: "Ouvrez « Ajouter une catégorie libre » : un libellé, les années de naissance (facultatives) et la règle de genre (« Tous genres », « Possiblement mixte » ou « Féminin »), puis « Ajouter ».",
      },
      {
        q: "Comment faire jouer deux catégories ensemble ?",
        a: "Dans « Rencontres entre catégories », cochez au moins deux catégories puis « Regrouper ». Leurs équipes se rencontrent au planning et partagent un classement. Choisissez ensuite « Première phase seulement » ou « Jusqu'à la fin » (phase finale comprise). « Séparer » défait le groupe.",
      },
      {
        q: "On me demande de supprimer le planning pour changer les groupes.",
        a: "Le planning enregistré dépend des groupes. « Supprimer le planning et changer les groupes » applique le changement ; il faudra régénérer le planning dans l'onglet Planning.",
      },
      {
        q: "Les groupes ne peuvent plus changer.",
        a: "Une fois le tournoi commencé (un résultat saisi ou un créneau lancé), les groupes sont figés. Si une catégorie du groupe est qualifiée pour la phase finale, l'option de fusion ne peut plus changer non plus.",
      },
    ],
  },
  {
    id: "ateliers",
    title: "Ateliers",
    intro:
      "Les ateliers sont les activités du tournoi. Ajoutez-les depuis le catalogue, réglez leur durée, leur terrain et leur barème, et indiquez s'ils sont en rotation.",
    blockers: [
      "Sans atelier, le planning ne se génère pas : « Ajoutez d'abord des catégories et des ateliers. »",
      "Au moins un atelier doit être « En rotation » : « Aucun atelier n'est en rotation : cochez « En rotation » sur au moins un atelier dans l'onglet Ateliers. »",
      "« Cet atelier figure au planning : modifiez ou régénérez le planning avant de le supprimer. »",
    ],
    faq: [
      {
        q: "Comment ajouter un atelier ?",
        a: "Dans « Catalogue d'activités », cliquez sur « Ajouter » en face de l'activité. Si elle n'existe pas, « Créer une activité personnalisée » (nom, famille, durée) puis « Créer et ajouter ».",
      },
      {
        q: "Que veut dire « En rotation » ?",
        a: "L'atelier accueille des rencontres à chaque tour de la rotation. Un atelier qui n'est pas en rotation sert aux ruptures et temps forts.",
      },
      {
        q: "Comment régler le barème d'un atelier ?",
        a: "Ouvrez l'atelier et choisissez le « Type de barème » : affrontement (victoire, nul, défaite), coopération (réussite, échec), rupture (gagnant·e·s, autres), classement par place ou contrat (rempli, non rempli). Indiquez les points puis « Enregistrer ».",
      },
      {
        q: "Comment donner la même durée à tous les ateliers ?",
        a: "Saisissez la durée dans « Appliquer à tous les ateliers : durée (min) » puis « Appliquer à tous ».",
      },
      {
        q: "Les prénoms des éducateur·rices sont-ils publics ?",
        a: "Non. Ils figurent seulement sur les fiches d'atelier imprimées depuis l'onglet Planning : ne diffusez pas ces fiches en ligne.",
      },
      {
        q: "Combien d'ateliers prévoir ?",
        a: "La « Répartition indicative du livret » propose un repère à partir du nombre d'équipes attendues (à partir de 6 équipes).",
      },
    ],
  },
  {
    id: "format",
    title: "Format",
    intro:
      "Le format fixe la phase finale, le déroulement (ruptures, durées, forfaits, qui saisit les résultats), les cartes coachs et l'ordre de départage des égalités.",
    blockers: [
      "Le format est figé dès qu'une catégorie est qualifiée pour la phase finale : annulez d'abord les qualifications depuis la table de marque pour le modifier.",
      "Les étapes de préparation ne comptent le format comme fait qu'après un « Enregistrer » sur cet onglet.",
    ],
    faq: [
      {
        q: "Quels formats de phase finale sont possibles ?",
        a: "« Aucune — classement seul », « Finale seule », « Demi-finales + finale », « Quarts + demi-finales + finale », « Tableau complet », « Matchs de classement pour tous » ou « Poule finale ». Le « Nombre de qualifiés » ne concerne que « Poule finale ».",
      },
      {
        q: "Qui saisit les résultats ?",
        a: "Réglage « Qui saisit les résultats » : « Animateur·rices et table de marque » ou « Table de marque seule ».",
      },
      {
        q: "Que sont les cartes coachs ?",
        a: "Chaque équipe dispose d'une carte de chaque type (« CHEH −1 », « Duel des coachs », « Double point ») pour toute la journée, à jouer avant le coup d'envoi d'une rencontre. Activez-les avec « Cartes coachs ».",
      },
      {
        q: "Comment sont départagées les égalités ?",
        a: "Par l'ordre de départage choisi sur cet onglet. En phase finale, le réglage « En cas d'égalité en phase finale » s'applique.",
      },
      {
        q: "Que valent les points de forfait ?",
        a: "« Points de forfait » : les points de classement de l'équipe forfait sur une rencontre. « Score d'un forfait (duel) » : le score attribué à son adversaire sur un atelier en affrontement (par exemple 3-0), qui gagne la rencontre.",
      },
    ],
  },
  {
    id: "inscriptions",
    title: "Inscriptions",
    intro:
      "Cet onglet règle les inscriptions (en ligne, date de clôture, plafond, liste d'attente, nombre de joueur·ses, exigences) et liste les inscriptions en attente.",
    blockers: [
      "Les inscriptions en ligne ne sont ouvertes que si trois conditions sont réunies : statut « Inscriptions ouvertes », « Inscriptions en ligne » sur Oui, date de clôture non passée.",
      "Plafond atteint sans liste d'attente : « Le tournoi est complet. »",
      "Les inscriptions en ligne arrivent « En attente » : elles ne sont pas planifiées tant que vous ne les avez pas confirmées.",
    ],
    faq: [
      {
        q: "Une équipe me dit que les inscriptions sont fermées.",
        a: "Vérifiez le statut (onglet Infos : « Inscriptions ouvertes »), le réglage « Inscriptions en ligne » et la « Date de clôture (heure de Paris) ». Le message affiché est « Les inscriptions sont fermées pour ce tournoi. »",
      },
      {
        q: "Comment limiter le nombre d'équipes ?",
        a: "Indiquez un « Plafond d'équipes ». Avec « Liste d'attente au-delà du plafond » sur Oui, les équipes suivantes passent en « Liste d'attente » ; sinon le tournoi est annoncé complet.",
      },
      {
        q: "Où confirmer les inscriptions ?",
        a: "Les compteurs « En attente », « Confirmées » et « Liste d'attente » sont en haut de l'onglet. Cliquez sur le nom d'une équipe en attente pour ouvrir sa fiche, ou passez par l'onglet Équipes et son bouton « Confirmer ».",
      },
      {
        q: "Que demander à l'inscription ?",
        a: "Dans « Exigences à l'inscription » : « Droit à l'image », « Affiliation / structure », « Téléphone du référent ». L'autorisation parentale est toujours demandée pour les joueur·ses mineur·es.",
      },
      {
        q: "Une équipe n'arrive pas à s'inscrire à cause du nombre de joueur·ses.",
        a: "Le message « Le nombre de joueur·ses ne respecte pas les limites du tournoi. » renvoie aux réglages « Joueur·ses par équipe (minimum) » et « (maximum) ».",
      },
      {
        q: "Où trouver le lien d'inscription à diffuser ?",
        a: "Le lien public du tournoi est rappelé sur cet onglet et sur l'onglet Infos.",
      },
    ],
  },
  {
    id: "equipes",
    title: "Équipes",
    intro:
      "Toutes les équipes du tournoi, avec leur statut. Vous pouvez en ajouter, en importer depuis un fichier Excel et composer des équipes avec les joueur·ses seul·es.",
    blockers: [
      "Seules les équipes « Confirmée » ou « Présente » sont planifiées ; une équipe « En attente » n'apparaît pas au planning.",
      "L'import n'est pas possible pour un tournoi en brouillon, terminé ou archivé.",
      "Ajout et import demandent d'abord des catégories et des réglages d'inscription enregistrés.",
    ],
    faq: [
      {
        q: "Comment changer le statut d'une équipe ?",
        a: "Sous chaque équipe, les boutons proposés dépendent de son statut : « Confirmer », « Refuser », « Liste d'attente », « Présente », « Forfait ».",
      },
      {
        q: "Comment importer plusieurs équipes ?",
        a: "« Importer / modèle Excel » : téléchargez le modèle vierge, remplissez-le (une ligne par joueur·se), chargez-le puis « Importer ». Les équipes sont créées confirmées, toutes d'un coup ou pas du tout ; importer deux fois le même fichier ne crée pas de doublon.",
      },
      {
        q: "Comment ajouter une équipe à la main ?",
        a: "« Ajouter une équipe » : l'équipe est enregistrée directement comme présente et reçoit son numéro. C'est possible tant que le tournoi accepte des inscriptions ou est en cours.",
      },
      {
        q: "Que faire des joueur·ses inscrit·es seul·es ?",
        a: "Ouvrez « Joueur·ses seul·es », puis « Proposer des équipes » : ajustez la proposition et cliquez sur « Valider la composition » pour créer les équipes.",
      },
      {
        q: "Une place s'est libérée : comment faire monter la liste d'attente ?",
        a: "Cliquez sur « Promouvoir la liste d'attente » (le bouton n'apparaît que s'il y a des équipes en liste d'attente).",
      },
      {
        q: "Que signifie l'avertissement d'éligibilité ?",
        a: "Un·e joueur·se ne correspond pas aux règles de sa catégorie (âge, genre). C'est un avertissement : vérifiez la fiche de l'équipe.",
      },
      {
        q: "Que veulent dire QPV et FRR ?",
        a: "Le nombre de joueur·ses habitant un quartier prioritaire (QPV) ou une commune France Ruralités Revitalisation (FRR, ex-ZRR) est calculé à partir de leur adresse, sans rien leur demander. Ces chiffres ne sont jamais publics.",
      },
    ],
  },
  {
    id: "planning",
    title: "Planning",
    intro:
      "L'assistant de planning construit la rotation dans votre navigateur à partir de vos réponses (jours, horaires, durée des tours, ruptures). Vous l'ajustez, l'enregistrez, puis le publiez pour le public et le staff.",
    blockers: [
      "Il faut des catégories, au moins un atelier en rotation et des équipes confirmées ou présentes.",
      "« Le tournoi est encore en brouillon : ouvrez-le avant de publier son planning. »",
      "On publie seulement un planning enregistré et sans conflit bloquant : « Enregistrez vos modifications avant de publier. », « Corrigez les conflits bloquants avant de publier. »",
      "« Des résultats sont déjà saisis : le planning ne peut plus être remplacé. »",
      "Pendant le tournoi, un planning modifié sans être republié ferme la saisie des résultats.",
    ],
    faq: [
      {
        q: "Comment générer le planning ?",
        a: "Répondez aux étapes de l'assistant (« Jours et scénario », « Horaires de chaque jour », « Durée et nombre de tours », « Ruptures et temps forts ») puis « Générer ». La génération peut prendre quelques secondes.",
      },
      {
        q: "Comment rendre le planning visible ?",
        a: "« Enregistrer », puis « Publier le planning (version n) ». « Dépublier » le retire : le public et le staff ne voient plus de planning jusqu'à la prochaine publication.",
      },
      {
        q: "J'ai ajouté des équipes après la génération.",
        a: "« Régénérer » refait la rotation (les ajustements manuels sont perdus) ; « Modifier les réponses et régénérer » rouvre l'assistant. Une fois le tournoi commencé, utilisez « Recalculer la suite du planning » : les tours commencés ne changent plus.",
      },
      {
        q: "Comment démarrer le tournoi ?",
        a: "Quand le planning publié est à jour, le bouton « Démarrer le tournoi » apparaît en haut de l'onglet. Il ouvre la saisie des résultats (animateur·rices et table de marque).",
      },
      {
        q: "Le planning a été modifié ailleurs.",
        a: "Message « Le planning a été modifié ailleurs depuis votre dernier chargement. Rechargez la page avant d'enregistrer. » Si vous avez perdu la connexion, votre saisie est conservée sur la page : réessayez.",
      },
      {
        q: "Quels documents puis-je imprimer ?",
        a: "Dans « Documents » : les PDF de la version publiée ou du brouillon en cours (pied de page « BROUILLON »), les fiches d'atelier, et la « Planche de QR à imprimer » (une vignette par équipe et par atelier).",
      },
    ],
  },
  {
    id: "plan",
    title: "Plan du site",
    intro:
      "Téléversez une image du lieu et placez-y les ateliers : le plan s'affiche sur le planning public et sur la page de chaque atelier.",
    blockers: [
      "Il faut d'abord des ateliers dans l'onglet Ateliers.",
      "Image au format PNG, JPEG ou WebP, 2 Mo maximum.",
    ],
    faq: [
      {
        q: "Comment placer un atelier ?",
        a: "Choisissez l'« Atelier à placer », puis cliquez sur l'image ; au clavier, saisissez la « Position horizontale (%) » et la « Position verticale (%) » puis « Placer ».",
      },
      {
        q: "Comment changer l'image ?",
        a: "Choisissez une nouvelle image dans « Remplacer l'image du plan » puis « Téléverser ». « Retirer le plan » le supprime.",
      },
      {
        q: "Le plan est-il obligatoire ?",
        a: "Non, il ne fait pas partie des étapes de préparation. Il aide seulement les équipes et le public à trouver les ateliers.",
      },
    ],
  },
  {
    id: "staff",
    title: "Staff",
    intro:
      "Les bénévoles accèdent à leur écran sans compte, par un lien ou un QR code que vous créez ici. Chaque accès a un rôle, des ateliers éventuels et une date d'expiration.",
    blockers: [
      "Par défaut, un accès expire à la fin du dernier jour du tournoi (23h59, heure de Paris).",
      "Un accès révoqué ou expiré ne fonctionne plus : « Ce lien d'accès n'est plus valable. Demandez-en un nouveau à l'organisateur. »",
      "Un lien staff ne s'ouvre pas depuis un navigateur où vous êtes connecté·e à votre compte : « Déconnectez-vous d'abord pour utiliser un accès staff. »",
    ],
    faq: [
      {
        q: "Comment créer un accès pour un·e bénévole ?",
        a: "Dans « Créer un accès staff » : un libellé (par exemple « Accueil samedi »), un rôle, éventuellement des ateliers (aucun = tous) et une expiration, puis « Créer l'accès ». Copiez le lien ou faites scanner le QR code.",
      },
      {
        q: "Quel rôle choisir ?",
        a: "« Saisie des scores » pour les animateur·rices d'atelier ; « Table de marque » pour la personne qui suit toutes les rencontres, corrige et pilote le chrono et l'écran géant ; « Accueil / inscriptions sur place » pour le pointage, les forfaits et les inscriptions sur place ; « Staff complet » pour tout cela à la fois.",
      },
      {
        q: "J'ai perdu le lien.",
        a: "Tant que l'accès est actif, « Afficher le lien et le QR » le réaffiche depuis la liste des accès. Si le réaffichage est indisponible, révoquez l'accès et créez-en un nouveau.",
      },
      {
        q: "Comment retirer un accès ?",
        a: "Cliquez sur « Révoquer « nom de l'accès » ». Les accès encore valides sont aussi révoqués automatiquement à l'archivage du tournoi.",
      },
      {
        q: "Qui est connecté avec un accès ?",
        a: "Chaque accès affiche le nombre de personnes connectées et leurs prénoms : chaque bénévole indique son prénom à la première ouverture du lien.",
      },
    ],
  },
  {
    id: "jour-j",
    title: "Le jour J",
    intro:
      "Le jour du tournoi se pilote depuis la table de marque (bouton « Table de marque » en haut du tournoi) : chrono, résultats, imprévus, phase finale et écran géant. L'accueil et les animateur·rices travaillent avec leurs accès staff.",
    blockers: [
      "La table de marque ouvre seulement quand le tournoi a démarré (« Démarrer le tournoi », onglet Planning).",
      "Après le délai de correction (début du tour suivant, ou 15 minutes après la fin du dernier tour du jour ou d'un bloc de rupture), seule la table de marque (ou le ou la chargé·e de tournoi) corrige un résultat, avec un motif.",
      "Une carte coach ne se joue qu'une fois par équipe : « Cette carte coach a déjà été jouée par cette équipe. »",
    ],
    faq: [
      {
        q: "Comment lancer un tour ?",
        a: "À la table de marque, choisissez le « Créneau à lancer » puis « Lancer » suivi du nom du tour ou du bloc. Le chrono propose ensuite « Pause », « Reprendre » et « Arrêter ».",
      },
      {
        q: "Le tournoi a pris du retard.",
        a: "Saisissez le « Retard (min) » et « À partir de » quel créneau, puis « Enregistrer le retard » : le créneau choisi et tous les suivants du jour sont décalés, délais de correction compris.",
      },
      {
        q: "Une équipe ne vient pas ou part en cours de journée.",
        a: "À l'accueil, l'équipe est déclarée forfait ; à la table de marque, « Forfait pour la journée… ». Une équipe forfait reste au planning : ses rencontres sont comptées comme perdues par forfait (réglages de l'onglet Format).",
      },
      {
        q: "Un atelier ne peut plus accueillir de rencontres.",
        a: "À la table de marque, « Fermer… », indiquez le motif (interne, jamais affiché au public) puis « Confirmer la fermeture ». Ses rencontres ne se saisissent plus ; « Rouvrir… » le rétablit.",
      },
      {
        q: "Comment afficher l'écran géant ?",
        a: "« Ouvrir l'écran géant » depuis la table de marque, sur l'ordinateur relié à l'écran. Vous pouvez y envoyer une annonce (« Afficher l'annonce »), le « Podium », la « Phase finale », puis « Reprendre le défilement ».",
      },
      {
        q: "Comment lancer la phase finale ?",
        a: "Quand toutes les rencontres d'une catégorie ou d'un groupe sont saisies, la table de marque propose « Qualifier » : le classement préliminaire est alors verrouillé jusqu'à l'annulation de la qualification.",
      },
      {
        q: "Un·e animateur·rice ne peut plus saisir son résultat.",
        a: "Le message « Le délai de saisie de cette rencontre est passé : demandez à la table de marque de saisir ou corriger le résultat. » signifie que la table doit le saisir, avec un motif.",
      },
    ],
    checklist: {
      title: "Fiche du jour J",
      steps: [
        {
          title: "La semaine d'avant",
          items: [
            "Ouvrez le site et votre espace au moins une fois : la base de données gratuite se met en pause après une semaine sans visite, et le site ne répond plus jusqu'à sa relance par l'administrateur de la plateforme.",
            "Vérifiez dans l'onglet Staff que chaque bénévole a son accès (rôle, ateliers, expiration), et dans l'onglet Planning que la version publiée est à jour.",
          ],
        },
        {
          title: "La veille",
          items: [
            "Imprimez depuis l'onglet Planning, rubrique « Documents », version publiée : « Toutes les fiches d'atelier » (avec les cases de score), « Toutes les feuilles d'équipe », le « Planning global » et la « Planche de QR à imprimer ».",
            "Ouvrez chaque lien staff sur le téléphone qui servira le jour J (« Afficher le lien et le QR », onglet Staff), dans un navigateur où personne n'est connecté à un compte.",
            "Faites faire une sauvegarde : l'administrateur de la plateforme lance le workflow « Sauvegarde » depuis l'onglet Actions de GitHub.",
            "Pour un gros tournoi, demandez à l'administrateur de la plateforme de passer le « Rafraîchissement des pages publiques » à 30 secondes (page Paramètres de l'administration).",
          ],
        },
        {
          title: "Le matin",
          items: [
            "Ouvrez la table de marque (bouton « Table de marque ») et l'écran géant sur l'ordinateur relié à l'écran, puis la page publique du tournoi sur un téléphone.",
            "Démarrez le tournoi (« Démarrer le tournoi », onglet Planning) avant le premier tour : la saisie des résultats reste fermée jusque-là.",
            "Donnez à chaque animateur·rice sa fiche d'atelier imprimée, même si tout fonctionne : c'est la solution de secours.",
            "Aucune mise à jour du site le jour du tournoi : l'administrateur de la plateforme les publie avant ou après.",
          ],
        },
        {
          title: "En cas de panne",
          items: [
            "Le réseau ou le site ne répond plus : continuez sur papier. Les animateur·rices notent chaque score sur leur fiche d'atelier, le tournoi suit le planning imprimé.",
            "Une saisie faite sans réseau reste à l'écran : réessayez quand le réseau revient, elle n'est enregistrée qu'une fois.",
            "Au retour du réseau, la table de marque ressaisit les scores des fiches papier ; passé le délai de correction, elle les saisit avec un motif (par exemple « panne de réseau »).",
            "Pour savoir si la panne vient d'un service : status.supabase.com (base de données) et www.cloudflarestatus.com (site). Prévenez l'administrateur de la plateforme.",
          ],
        },
      ],
    },
  },
  {
    id: "statistiques",
    title: "Statistiques",
    intro:
      "L'onglet Statistiques apparaît dès que le tournoi n'est plus en brouillon : participation, sport et organisation, avec un bilan en PDF.",
    blockers: [
      "Les statistiques sont calculées dans votre navigateur : l'affichage peut prendre quelques secondes.",
      "La durée prévue des journées ne compte que le planning publié : une phase finale sans créneau prévu allonge l'écart.",
    ],
    faq: [
      {
        q: "Que trouve-t-on dans les statistiques ?",
        a: "« Participation » (âges, filles et garçons, affiliations, équipes mixtes…), « Sport » (podiums, résultats) et « Organisation » (durée prévue et réelle de chaque journée).",
      },
      {
        q: "Comment obtenir un bilan à transmettre ?",
        a: "Avec le bouton « Bilan (PDF) ».",
      },
      {
        q: "Que voit le public ?",
        a: "« Voir la page publique des statistiques » montre la version publique : des chiffres agrégés seulement, sans QPV ni FRR, sans affiliation, sans aucun nom.",
      },
      {
        q: "Les statistiques ne s'affichent pas.",
        a: "Le message « Les statistiques ne peuvent pas être chargées pour le moment. Réessayez plus tard. » indique un souci de lecture passager : rechargez la page un peu plus tard.",
      },
    ],
  },
  {
    id: "resultats",
    title: "Résultats",
    intro:
      "L'onglet Résultats apparaît quand le tournoi est terminé : exports, qualification nationale, correction d'un score, trophées et archivage.",
    blockers: [
      "Le tournoi terminé, le classement ne change plus : seule la correction d'un score avec motif reste possible, sur cet onglet.",
      "Les cartes coachs, le 11 Story et les bonus ne se corrigent plus après la fin du tournoi.",
      "Archiver le tournoi est définitif : il passe en lecture seule pour tout le monde.",
    ],
    faq: [
      {
        q: "Quels exports sont disponibles ?",
        a: "« Résultats (Excel) », « Participants (Excel) » et « Palmarès (PDF) ». Le fichier des participants contient des données personnelles : un avertissement est à confirmer avant le téléchargement.",
      },
      {
        q: "Comment corriger un score après la fin ?",
        a: "Dans « Corriger un score », choisissez la rencontre, corrigez le score ou le forfait et indiquez un motif obligatoire. Une rencontre préliminaire d'une catégorie qualifiée en phase finale reste verrouillée.",
      },
      {
        q: "Comment désigner l'équipe qualifiée pour la finale nationale ?",
        a: "Sur un tournoi qualifiant, une équipe est proposée par catégorie : « Confirmer », ou « Désigner une autre équipe » avec un motif. Un avertissement signale les joueur·ses en TIPO, dont le titre n'est pas valable pour la finale nationale ; la confirmation reste possible.",
      },
      {
        q: "Les trophées n'ont pas été enregistrés.",
        a: "Le message « Tournoi terminé, mais les trophées n'ont pas pu être enregistrés. » s'accompagne du bouton « Recalculer les trophées » : cliquez dessus.",
      },
      {
        q: "Comment voir ce que voit le public ?",
        a: "« Voir la page publique des résultats ».",
      },
    ],
  },
  {
    id: "apres",
    title: "Après le tournoi",
    intro:
      "Une fois le tournoi terminé : trophées, archivage et saison. Les données restent consultables et exportables, même archivées.",
    blockers: [
      "Un tournoi terminé est archivé automatiquement 30 jours après sa fin ; la date est affichée sur l'onglet Résultats (« Archivage automatique le … »).",
      "Un tournoi qualifiant dont une catégorie n'a pas d'équipe confirmée pour la finale nationale n'est pas archivé automatiquement : « Archivage automatique suspendu : qualification nationale à confirmer ».",
      "Après l'archivage, plus aucune modification : informations, équipes, planning, résultats et qualifications sont figés, et les accès staff sont révoqués.",
    ],
    faq: [
      {
        q: "Comment archiver moi-même ?",
        a: "Sur l'onglet Résultats, « Archiver le tournoi », puis confirmez. Si une qualification nationale n'est pas confirmée, elle ne pourra plus l'être.",
      },
      {
        q: "Que devient un tournoi archivé ?",
        a: "Il reste visible du public (résultats, classement, statistiques) et dans vos tournois avec le filtre « Archivés ». Les exports restent disponibles.",
      },
      {
        q: "Quand les trophées sont-ils attribués ?",
        a: "Au passage du tournoi à « Terminé ». Les joueur·ses fidèles d'un tournoi à l'autre reçoivent aussi des badges de fidélité, visibles dans les listes d'équipes.",
      },
      {
        q: "Où suivre l'ensemble de la saison ?",
        a: "Le « Tableau de saison » de « Mon espace » réunit les chiffres des tournois terminés ou archivés de la saison pour votre comité.",
      },
      {
        q: "Comment refaire le même tournoi l'an prochain ?",
        a: "Dupliquez-le depuis sa carte (« Dupliquer ») : la copie reprend réglages, catégories et ateliers, avec de nouvelles dates.",
      },
    ],
  },
];
