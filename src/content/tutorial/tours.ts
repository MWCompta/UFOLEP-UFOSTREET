import { isArchitect, type SessionUser } from "@/lib/auth/session-model";
import type { TourId } from "@/lib/tutorial/types";

/**
 * Capacité nécessaire pour qu'une étape ait un sens (le bloc pointé n'existe pas sans elle) :
 * `manage_tournaments` : « Créer un tournoi », « Mes tournois », « À faire maintenant » ;
 * `season_access` : « Tableau de saison ».
 */
export type TourRequirement = "manage_tournaments" | "season_access";

/**
 * Une étape du didacticiel. `target` : valeur d'un attribut `data-tour="…"` posé sur la page,
 * `null` : bulle centrée sans pointer. Cible absente ou masquée : bulle centrée aussi.
 * `requires` : étape retirée pour qui n'a pas cette capacité (voir `stepsFor`).
 */
export type TourStep = { target: string | null; title: string; body: string; requires?: TourRequirement };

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
      body: "Votre tableau de bord réunit l'essentiel de votre activité. Ce tour dure une minute ; « Passer » le ferme à tout moment.",
    },
    {
      target: "a-faire",
      requires: "manage_tournaments",
      title: "À faire maintenant",
      body: "L'urgent en un coup d'œil : inscriptions à valider, planning à publier, qualification nationale à confirmer. Chaque ligne ouvre l'onglet concerné.",
    },
    {
      target: "mes-tournois",
      requires: "manage_tournaments",
      title: "Mes tournois",
      body: "Une carte par tournoi, avec son avancement. « À venir », « Terminés » et « Archivés » filtrent la liste ; « Gérer mes tournois » les affiche tous.",
    },
    {
      target: "creer-tournoi",
      requires: "manage_tournaments",
      title: "Créer un tournoi",
      body: "Un nom, des dates, un lieu : le tournoi naît en « Brouillon », invisible du public. Vous le préparez ensuite onglet par onglet.",
    },
    {
      target: "saison",
      requires: "season_access",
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

/** Peut créer et gérer des tournois : architecte ou chargé·e de tournoi. */
export function canManageTournaments(user: SessionUser): boolean {
  return isArchitect(user) || user.roles.some((r) => r.role === "tournament_manager");
}

/**
 * Mêmes conditions que le tableau de bord (`src/app/(site)/espace/page.tsx`) pour afficher les blocs :
 * `isTournamentManager` et `seasonAccess`.
 */
const CAPABILITIES: Record<TourRequirement, (user: SessionUser) => boolean> = {
  manage_tournaments: canManageTournaments,
  season_access: (user) =>
    isArchitect(user) ||
    user.roles.some((r) => (r.role === "committee_manager" || r.role === "tournament_manager") && r.committeeId !== null),
};

/** Étapes du parcours pour cette personne : celles d'une capacité qu'elle n'a pas sont retirées. */
export function stepsFor(tour: TourId, user: SessionUser): TourStep[] {
  return TOURS[tour].filter((step) => !step.requires || CAPABILITIES[step.requires](user));
}
