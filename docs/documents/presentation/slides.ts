/**
 * Contenu de la présentation pour les financeurs et partenaires.
 *
 * Fabriquée par scripts/documents/build-presentation.ts (pnpm
 * documents:presentation). Règles (spec module 9, § 5) : un titre, une
 * phrase forte, au plus 3 éléments par diapositive ; le discours complet
 * dans `notes` ; aucune technique, aucun chiffre de participation, aucun
 * événement daté. Chaque argument décrit ce que le site fait réellement.
 *
 * `image` : nom d'une capture de docs/documents/captures/ (données de
 * démonstration, noms d'équipes fictifs).
 */

export type Slide = {
  title: string;
  line?: string;
  points?: string[];
  image?: string;
  notes: string;
};

export const SLIDES: Slide[] = [
  {
    title: "UFOSTREET League",
    line: "Fais vivre le ballon",
    points: ["La plateforme des tournois multisports UFOSTREET du réseau UFOLEP"],
    notes:
      "Bonjour à toutes et à tous, et merci de nous accorder ce temps. " +
      "Je vais vous présenter UFOSTREET League, la plateforme que l'UFOLEP a construite pour ses tournois multisports UFOSTREET. " +
      "UFOSTREET, ce sont des tournois où des adolescent·es enchaînent des sports classiques, du sport-citoyenneté et des cultures urbaines. " +
      "Ces tournois touchent souvent des jeunes de quartiers prioritaires et de communes rurales, ceux que l'on a le plus de mal à faire venir au sport. " +
      "UFOSTREET League n'est pas le site d'un événement : c'est l'outil commun de tout le réseau, pour chaque tournoi, dans chaque département. " +
      "Notre devise, « Fais vivre le ballon », résume l'esprit : faire bouger les jeunes, et faire circuler l'information aussi vite que le ballon. " +
      "En quelques minutes, je vais vous montrer pourquoi cet outil change la façon dont nous organisons, mesurons et valorisons notre action.",
  },
  {
    title: "Un tournoi que personne ne sait outiller",
    line: "Sport, citoyenneté et cultures urbaines dans un même tournoi : aucun outil existant ne sait l'organiser.",
    points: [
      "Plusieurs ateliers joués en même temps, en rotation",
      "Des règles propres : défis, ruptures, bonus",
      "Jusqu'ici : papier, tableurs et ressaisies",
    ],
    notes:
      "Commençons par le constat. " +
      "Un tournoi UFOSTREET ne ressemble à aucun autre : les équipes tournent d'atelier en atelier, du basket au foot, des cultures urbaines au sport-citoyenneté. " +
      "Les points ne se comptent pas comme dans un championnat classique : il y a des ruptures, des défis collectifs, des bonus, des départages particuliers. " +
      "Les outils de tournoi que nous connaissons gèrent un sport à la fois, pas ce mélange. " +
      "Résultat, jusqu'ici, chaque comité bricolait avec du papier, des tableurs et beaucoup de ressaisie, souvent tard le soir. " +
      "Et une fois le tournoi fini, les informations restaient dispersées, difficiles à rassembler et à comparer. " +
      "C'est ce manque que nous avons décidé de combler.",
  },
  {
    title: "Un outil entièrement dédié à notre tournoi",
    line: "UFOSTREET League accompagne chaque tournoi de bout en bout, de la création au bilan.",
    points: [
      "Avant : inscriptions et planning automatique",
      "Pendant : scores et classement en direct",
      "Après : résultats, statistiques, archives",
    ],
    image: "ecran-geant.png",
    notes:
      "Notre réponse, c'est un outil conçu pour notre tournoi, et pour lui seul. " +
      "Il applique le règlement UFOSTREET : les ateliers, les rotations, les points, les défis et la phase finale. " +
      "Avant le tournoi, il reçoit les inscriptions en ligne et génère le planning de rotation en quelques secondes. " +
      "Pendant le tournoi, chaque score saisi met à jour le classement, sur les téléphones comme sur l'écran géant que vous voyez ici. " +
      "Après le tournoi, il produit les résultats, les statistiques et garde tout en mémoire pour le bilan de la saison. " +
      "À notre connaissance, aucun autre outil ne sait faire cela pour un tournoi multisports de ce type. " +
      "C'est un outil qui nous appartient et qui évolue avec nos besoins.",
  },
  {
    title: "Tout remonte au national, en un instant",
    line: "Les données de tous les comités sont réunies dans un même outil et consolidées au niveau national, sans courir après.",
    points: [
      "Plus aucun tableur à réclamer ni à compiler",
      "Une vue nationale de la saison, toujours à jour",
      "Un bilan qui grandit avec chaque comité qui nous rejoint",
    ],
    notes:
      "Voici sans doute l'apport le plus fort de la plateforme. " +
      "Chaque comité organise ses tournois dans le même outil, avec les mêmes règles et les mêmes indicateurs. " +
      "Dès qu'un tournoi est terminé, ses chiffres rejoignent automatiquement le bilan de la saison. " +
      "Au niveau national, l'équipe qui administre la plateforme dispose d'une vue « National » qui rassemble tous les comités en un instant. " +
      "Fini les relances par e-mail, les tableaux qui arrivent en retard et les chiffres qu'on recompte à la main. " +
      "Plus les comités rejoignent l'outil, plus cette vue nationale devient complète et précieuse. " +
      "Pour vous, partenaires, c'est la garantie d'un bilan rapide, homogène et fiable de notre action.",
  },
  {
    title: "Des scores et des statistiques mutualisés",
    line: "Chaque résultat saisi nourrit les statistiques du tournoi, du comité et de la saison.",
    points: [
      "Les mêmes calculs partout : des chiffres comparables",
      "D'un tournoi à l'autre, d'un comité à l'autre",
      "Aucune saisie en plus pour les bénévoles",
    ],
    image: "classement-public-mobile.png",
    notes:
      "Deuxième force : la mutualisation. " +
      "Un score saisi sur le terrain ne sert pas qu'au classement du jour : il alimente aussi les statistiques du tournoi, puis celles du comité et de la saison. " +
      "Comme tous les comités utilisent les mêmes règles de calcul, les chiffres d'un département se comparent enfin à ceux d'un autre. " +
      "On voit aussi quels jeunes reviennent d'un tournoi à l'autre. " +
      "Tout cela sans demander le moindre effort supplémentaire aux bénévoles : les statistiques se déduisent de ce qui est déjà saisi. " +
      "Nous passons ainsi d'informations éparpillées à une connaissance partagée de notre activité.",
  },
  {
    title: "L'inclusion mesurée, sans questionner les jeunes",
    line: "Le quartier prioritaire ou la commune rurale se déduisent de l'adresse : la question n'est jamais posée.",
    points: [
      "Quartiers prioritaires et communes rurales",
      "La place des filles dans chaque tournoi",
      "La fidélité des jeunes d'un tournoi à l'autre",
    ],
    notes:
      "Parlons maintenant d'inclusion, qui est au cœur de UFOSTREET. " +
      "Demander à un jeune s'il habite un quartier prioritaire est délicat, et souvent il ne le sait pas lui-même. " +
      "La plateforme ne pose donc jamais la question : elle situe chaque adresse par rapport aux quartiers prioritaires de la politique de la ville et aux communes rurales classées. " +
      "Elle mesure aussi la place des filles dans chaque tournoi. " +
      "Et elle reconnaît les jeunes qui reviennent d'un tournoi à l'autre, ce qui permet de mesurer la fidélité, pas seulement la fréquentation. " +
      "Ces indicateurs sont exactement ceux que nos financeurs nous demandent, et ils sont désormais produits automatiquement. " +
      "L'appartenance d'un jeune à un quartier prioritaire ou à une commune rurale, comme son adresse, n'est jamais affichée en public : elle reste réservée aux organisateur·rices.",
  },
  {
    title: "Des jeunes plus engagés",
    line: "Défis, trophées et badges donnent à chaque équipe une raison de se dépasser.",
    points: [
      "Des défis d'équipe à relever pendant le tournoi",
      "Des trophées remis à la clôture",
      "Des badges de fidélité pour celles et ceux qui reviennent",
    ],
    image: "equipe-defis-mobile.png",
    notes:
      "L'outil ne sert pas qu'aux organisateur·rices : il parle aussi aux jeunes. " +
      "Chaque équipe a sa propre page, avec sa prochaine station, ses résultats et ses défis, comme vous le voyez ici. " +
      "Les défis récompensent les séries de victoires, la régularité ou la performance sur un atelier. " +
      "À la clôture, les équipes reçoivent des trophées qu'elles gardent en souvenir. " +
      "Et dès sa deuxième participation, un jeune reçoit un badge de fidélité, qui progresse à chaque nouveau tournoi. " +
      "Chaque équipe peut même télécharger une carte à partager, sans aucun nom de jeune. " +
      "Tout cela donne envie de revenir, et c'est précisément ce que nous cherchons : des jeunes qui s'inscrivent dans la durée.",
  },
  {
    title: "Le jour J, simplifié",
    line: "Les bénévoles sont opérationnels en une minute, avec un simple lien ou un QR code, sans créer de compte.",
    points: [
      "Les scores saisis sur téléphone, au bord du terrain",
      "Une table de marque qui pilote le chronomètre",
      "Un écran géant qui fait vivre le tournoi",
    ],
    image: "saisie-staff-mobile.png",
    notes:
      "Le jour du tournoi, tout doit être simple, parce que nos bénévoles ne sont pas des informaticien·nes. " +
      "L'organisateur·rice leur remet un lien ou un QR code : en une minute, ils sont prêts, sans compte ni mot de passe. " +
      "Chacun saisit les scores de son atelier sur son propre téléphone, avec de gros boutons, comme sur cette image. " +
      "La table de marque voit toutes les rencontres, lance chaque tour au chronomètre et absorbe les retards. " +
      "L'écran géant affiche en continu le chrono, les classements et les annonces, ce qui donne au tournoi une vraie ambiance de compétition. " +
      "Ces accès sont limités à leur rôle : les bénévoles ne voient jamais les informations personnelles des jeunes. " +
      "Moins de papier, moins d'erreurs, et plus de temps passé avec les jeunes.",
  },
  {
    title: "Le public vit le tournoi en direct",
    line: "Jeunes, familles et partenaires suivent tout sur leur téléphone, sans compte.",
    points: [
      "Le planning et la prochaine station de chaque équipe",
      "Le classement à jour quelques secondes après chaque score",
      "Des résultats et des podiums qui restent en ligne",
    ],
    image: "planning-public-mobile.png",
    notes:
      "Le tournoi se vit aussi en dehors des terrains. " +
      "Un QR code suffit pour que les jeunes, les familles ou vous-mêmes, partenaires, suiviez le tournoi sur votre téléphone. " +
      "Chacun retrouve le planning, la prochaine station de son équipe et le classement, mis à jour quelques secondes après chaque score. " +
      "Les jeunes ne se perdent plus entre les ateliers, et les familles suivent leurs progrès en direct. " +
      "Après le tournoi, la page devient une page de résultats permanente, avec les podiums et tous les scores. " +
      "C'est aussi une vitrine de notre action, ouverte à toutes et à tous, tournoi après tournoi.",
  },
  {
    title: "Des données protégées",
    line: "Les informations des jeunes restent entre les mains de celles et ceux qui organisent.",
    points: [
      "Des données hébergées dans l'Union européenne",
      "Des fiches lisibles seulement par qui gère le tournoi",
      "Aucun nom de jeune affiché publiquement",
    ],
    notes:
      "Nous travaillons avec des mineur·es, la protection de leurs données n'est donc pas négociable. " +
      "Les données sont hébergées dans l'Union européenne, dans le cadre du RGPD. " +
      "Les fiches des jeunes ne sont lisibles que par la personne qui gère le tournoi et par l'équipe qui administre la plateforme. " +
      "En public, on ne voit que des noms d'équipes, des scores et des chiffres d'ensemble, jamais un nom, une adresse ou une date de naissance. " +
      "Une fois terminé, chaque tournoi est archivé, au besoin automatiquement, et passe en lecture seule ; les accès des bénévoles sont alors révoqués. " +
      "La durée de conservation des fiches sera fixée avec les responsables RGPD de l'UFOLEP. " +
      "Vous pouvez donc nous accompagner en toute confiance.",
  },
  {
    title: "Prêt pour chaque département",
    line: "Un comité rejoint la plateforme sans aucun développement et crée ses tournois dès le premier jour.",
    points: [
      "Un nouveau comité ajouté en quelques clics",
      "Les couleurs, le logo et les photos du dispositif",
      "Pensé pour d'autres dispositifs que UFOSTREET",
    ],
    notes:
      "La plateforme a été pensée dès le départ pour tout le réseau UFOLEP, pas pour un seul département. " +
      "Ajouter un comité se fait en quelques clics depuis l'administration, sans faire appel à un développeur. " +
      "Les organisateur·rices de ce comité demandent leur accès, l'administration le valide, et ils peuvent créer leur premier tournoi aussitôt. " +
      "L'identité visuelle du dispositif, ses couleurs, son logo et ses photos, se règle elle aussi sans développement. " +
      "Et l'outil est prêt à accueillir d'autres dispositifs que UFOSTREET, pour aller plus loin demain. " +
      "Chaque nouveau comité renforce l'ensemble : plus de tournois, plus de données, une vision nationale plus juste. " +
      "Votre soutien peut donc profiter à tout le territoire, et pas seulement à un événement.",
  },
  {
    title: "Montrer notre force, notre organisation",
    line: "Un réseau organisé, des chiffres fiables, des jeunes valorisés.",
    points: ["Contact : valentin.daux@ligue54.org"],
    notes:
      "Pour conclure, UFOSTREET League est bien plus qu'un site de tournoi. " +
      "C'est la preuve de notre capacité à nous organiser, ensemble, à l'échelle nationale. " +
      "C'est un outil unique, entièrement adapté à notre tournoi multisports, que personne d'autre ne sait proposer aujourd'hui. " +
      "Il nous permet de vous rendre compte de notre action rapidement, avec des chiffres fiables et comparables. " +
      "Et il met les jeunes au centre, avec un tournoi plus vivant et plus engageant. " +
      "Nous serions heureux de vous compter à nos côtés pour l'étendre à de nouveaux comités. " +
      "Pour toute question ou pour une démonstration, vous pouvez écrire à valentin.daux@ligue54.org. " +
      "Merci de votre attention.",
  },
];
