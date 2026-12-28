/** Textes de la page « Mentions légales », et coordonnées communes aux deux pages légales. */

export type LegalSection = {
  title: string;
  paragraphs?: string[];
  items?: string[];
};

export const PUBLISHER = "UFOLEP 54";
export const PUBLISHER_ADDRESS = "49 rue Isabey, 54000 Nancy";
export const PUBLISHER_PHONE = "07 49 69 77 63";
export const LEGAL_CONTACT = "valentin.daux@ligue54.org";

export const MENTIONS_SECTIONS: LegalSection[] = [
  {
    title: "Éditeur du site",
    paragraphs: [
      `${PUBLISHER}, ${PUBLISHER_ADDRESS}. Téléphone : ${PUBLISHER_PHONE}.`,
      "Le site présente et organise les tournois UFOSTREET League, un dispositif de l'UFOLEP.",
    ],
  },
  {
    title: "Directeur de la publication",
    paragraphs: ["Valentin Daux, chargé de projets et éducateur sportif APA."],
  },
  {
    title: "Contact",
    paragraphs: ["Pour toute question sur le site ou sur vos données, écrivez à l'adresse ci-dessous."],
  },
  {
    title: "Hébergement",
    items: [
      "Site : Cloudflare, Inc., 101 Townsend Street, San Francisco, CA 94107, États-Unis — téléphone : +1 650 319 8930 — cloudflare.com.",
      "Base de données et fichiers : Supabase, Inc., 970 Toa Payoh North #07-04, Singapour 318992 — supabase.com (données en région Irlande, Union européenne).",
      "Envoi des e-mails : Resend (États-Unis).",
    ],
  },
];
