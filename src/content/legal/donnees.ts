/** Textes de la page « Données personnelles ». */
import { LEGAL_CONTACT, PUBLISHER, PUBLISHER_ADDRESS, type LegalSection } from "./mentions";

export const DONNEES_SECTIONS: LegalSection[] = [
  {
    title: "Responsable de traitement",
    paragraphs: [`${PUBLISHER}, ${PUBLISHER_ADDRESS}. Contact : ${LEGAL_CONTACT}.`],
  },
  {
    title: "Quelles données",
    items: [
      "Joueur·ses et personnes inscrites seules : nom, prénom, date de naissance, genre, adresse et position du domicile, autorisation parentale, droit à l'image, affiliation (licence, UFOPASS, TIPO).",
      "Contact de l'équipe ou responsable légal : nom, adresse e-mail, téléphone ; nom et structure de l'équipe.",
      "Demandes d'accès des organisateur·rices : nom, prénom, adresse e-mail, comité, fonction, message.",
      "Équipes d'encadrement sur place : prénom.",
    ],
  },
  {
    title: "Pourquoi",
    items: [
      "L'organisation des tournois : inscriptions, contrôle de l'âge et de la catégorie, contact des équipes, déroulement du jour J.",
      "Des statistiques de participation, d'un tournoi et d'une saison à l'autre, dont la part de joueur·ses qui habitent un quartier prioritaire de la ville (QPV) ou une commune France Ruralités Revitalisation (FRR), et le suivi des TIPO.",
      "La position du domicile, tirée de l'adresse choisie, est enregistrée pour établir ces statistiques (QPV, FRR, TIPO).",
      "La gestion des accès des organisateur·rices et la protection du site contre les envois abusifs.",
    ],
  },
  {
    title: "Base légale",
    items: [
      "Organisation des tournois et gestion des accès : votre demande d'inscription ou d'accès (mesures prises à votre demande).",
      "Statistiques de participation et protection du site : l'intérêt légitime de l'UFOLEP à connaître le public de ses actions et à les protéger.",
      "Droit à l'image : votre consentement, que vous pouvez retirer à tout moment. Pour les mineur·es, l'autorisation d'un responsable légal est demandée.",
    ],
  },
  {
    title: "Qui les reçoit",
    paragraphs: [
      "L'organisateur·rice de votre comité UFOLEP, qui gère le tournoi, et l'architecte de la plateforme, qui l'administre.",
      "Les pages publiques montrent les équipes, les scores et des chiffres globaux, jamais le nom, l'adresse, la date de naissance ou le contact d'un·e joueur·se.",
    ],
  },
  {
    title: "Prestataires techniques",
    paragraphs: ["Ils traitent des données pour le compte de l'UFOLEP :"],
    items: [
      "Supabase : base de données, Irlande (Union européenne).",
      "Cloudflare, Inc. (États-Unis) : hébergement du site.",
      "Resend (États-Unis) : envoi des e-mails liés aux comptes et aux demandes d'accès des organisateur·rices.",
    ],
  },
  {
    title: "Recherche d'adresse",
    paragraphs: [
      "Pour proposer des adresses, le texte de l'adresse saisie est envoyé au service public de géocodage de l'IGN (Géoplateforme), sans nom.",
    ],
  },
  {
    title: "Durée de conservation",
    paragraphs: ["Les données sont conservées pour l'instant ; durée définitive à fixer avec l'UFOLEP."],
  },
  {
    title: "Cookies",
    paragraphs: [
      "Le site n'affiche pas de publicité. Il utilise seulement les cookies et la mémoire du navigateur nécessaires à son fonctionnement, par exemple pour rester connecté·e.",
    ],
  },
  {
    title: "Vos droits",
    paragraphs: [
      "Vous avez un droit d'accès à vos données, de rectification, d'effacement et d'opposition. Pour un·e mineur·e, un responsable légal peut faire la demande.",
      `Les demandes d'accès, de rectification, d'effacement et d'opposition sont envoyées par e-mail à ${LEGAL_CONTACT} ; l'administrateur·rice de la plateforme les traite dans un délai d'un mois.`,
      "Si vous estimez que vos droits ne sont pas respectés, vous pouvez déposer une réclamation auprès de la CNIL (www.cnil.fr).",
    ],
  },
];
