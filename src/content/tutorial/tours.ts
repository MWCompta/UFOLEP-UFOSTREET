import type { TourId } from "@/lib/tutorial/types";

/**
 * Une étape du didacticiel. `target` : valeur d'un attribut `data-tour="…"` posé sur la page,
 * `null` : bulle centrée sans pointer. Cible absente ou masquée : bulle centrée aussi.
 */
export type TourStep = { target: string | null; title: string; body: string };

/**
 * Étapes des trois parcours (spec module 9 § 6). Chaque parcours ne pointe que des éléments de sa page :
 * `decouverte` le tableau de bord `/espace`, `administration` le menu de `/admin`,
 * `premier_tournoi` l'en-tête de l'espace d'un tournoi.
 */
export const TOURS: Record<TourId, TourStep[]> = {
  decouverte: [
    {
      target: null,
      title: "Bienvenue dans votre espace",
      body: "Votre tableau de bord réunit vos tournois, ce qui reste à faire et les chiffres de la saison. Ce tour dure une minute ; « Passer » le ferme à tout moment.",
    },
    {
      target: "a-faire",
      title: "À faire maintenant",
      body: "L'urgent en un coup d'œil : inscriptions à valider, planning à publier, qualification nationale à confirmer. Chaque ligne ouvre l'onglet concerné.",
    },
    {
      target: "mes-tournois",
      title: "Mes tournois",
      body: "Une carte par tournoi, avec son avancement. « À venir », « Terminés » et « Archivés » filtrent la liste ; « Gérer mes tournois » les affiche tous.",
    },
    {
      target: "creer-tournoi",
      title: "Créer un tournoi",
      body: "Un nom, des dates, un lieu : le tournoi naît en « Brouillon », invisible du public. Vous le préparez ensuite onglet par onglet.",
    },
    {
      target: "saison",
      title: "Votre saison",
      body: "Tournois, équipes, part de filles, de jeunes des QPV et de fidèles : vos chiffres de la saison. « Tableau de saison » ouvre le détail complet.",
    },
    {
      target: "aide",
      title: "Besoin d'aide ?",
      body: "La page « Aide » répond aux questions courantes, classées comme les onglets d'un tournoi. Vous pouvez y relancer ce didacticiel.",
    },
  ],
  administration: [
    {
      target: "admin-menu",
      title: "Le menu d'administration",
      body: "« Demandes » pour valider les accès, « Utilisateurs » pour les rôles, « Comités » et « Dispositifs » pour les structures, « Catalogue » pour les ateliers proposés.",
    },
    {
      target: "admin-documents",
      title: "Documents",
      body: "Le document technique (PDF) et la présentation pour les partenaires (PowerPoint) se téléchargent ici, dans leur dernière version.",
    },
    {
      target: "espace-tournois",
      title: "Vers l'espace des tournois",
      body: "Le titre « Administration » ramène à votre espace : tableau de bord, tournois et « Créer un tournoi ».",
    },
    {
      target: "aide",
      title: "Besoin d'aide ?",
      body: "La page « Aide » réunit les réponses classées par onglet de tournoi. Vous pouvez y relancer les didacticiels.",
    },
  ],
  premier_tournoi: [
    {
      target: "onglets",
      title: "Préparez dans l'ordre",
      body: "Infos → Catégories → Ateliers → Format → Inscriptions → Équipes → Planning → Plan du site → Staff. Le bloc « Préparation » montre les étapes faites.",
    },
    {
      target: "statut",
      title: "Statut et publication",
      body: "Le tournoi naît en « Brouillon ». Dans « Infos », « Passer à « Inscriptions ouvertes » » rend sa page publique visible et ouvre les inscriptions.",
    },
    {
      target: "onglet-planning",
      title: "Le planning",
      body: "« Planning » génère les rencontres à partir du format et des équipes. Rien n'est visible avant « Publier le planning » : public et staff voient alors cette version.",
    },
    {
      target: "onglet-staff",
      title: "L'accès du staff",
      body: "« Staff » crée un lien ou un QR code qui donne accès, sans compte, à l'écran du staff. Par défaut, l'accès expire à la fin du dernier jour du tournoi.",
    },
    {
      target: "table-de-marque",
      title: "Le jour J",
      body: "« Table de marque » sert à saisir les scores en direct. Elle pilote aussi l'écran géant : annonce, podium, phase finale.",
    },
    {
      target: null,
      title: "Clôture et résultats",
      body: "En fin de tournoi : « Terminer le tournoi / voir les résultats » dans « Infos ». L'onglet « Résultats » apparaît : classements, exports, puis « Archiver le tournoi ».",
    },
  ],
};
