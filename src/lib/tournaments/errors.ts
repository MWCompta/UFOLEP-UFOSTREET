const MESSAGES: Record<string, string> = {
  // Création, duplication, statut
  INVALID_FORM: "Formulaire invalide : vérifiez les champs.",
  NO_CURRENT_SEASON: "Aucune saison courante n'est définie. Contactez l'administrateur·rice de la plateforme.",
  NO_PROGRAM: "Le dispositif UFOSTREET est introuvable. Contactez l'administrateur·rice de la plateforme.",
  FORBIDDEN: "Action non autorisée.",
  INVALID_STATUS_TRANSITION: "Ce changement de statut n'est pas possible.",
  INVALID_STATUS: "Statut invalide.",
  TOURNAMENT_STARTED: "Ce tournoi a commencé : il ne peut plus être supprimé. Vous pouvez l'archiver.",
  INVALID_TOURNAMENT: "Tournoi invalide : vérifiez le nom et les dates.",
  INVALID_SLUG: "Adresse du tournoi invalide.",
  SLUG_TAKEN: "Cette adresse de tournoi est déjà utilisée, réessayez.",
  INVALID_REASON: "Le motif est invalide.",
  INVALID_SETTINGS: "Réglages du tournoi invalides.",
  STORED_SETTINGS_INVALID:
    "Les réglages enregistrés de ce tournoi sont illisibles : enregistrement refusé pour ne pas les écraser. Contactez l'administrateur·rice de la plateforme.",
  // Ateliers, catégories
  ACTIVITY_NOT_AVAILABLE: "Cette activité n'est pas disponible pour ce tournoi.",
  ACTIVITY_NAME_TAKEN: "Une activité de ce nom existe déjà pour ce comité.",
  WORKSHOP_IN_SCHEDULE: "Cet atelier figure au planning : modifiez ou régénérez le planning avant de le supprimer.",
  WORKSHOP_NOT_FOUND: "Atelier introuvable pour ce tournoi.",
  INVALID_WORKSHOP: "Atelier invalide.",
  CATEGORY_HAS_TEAMS:
    "Impossible de supprimer une catégorie qui contient des équipes ou qui est utilisée dans le planning.",
  CATEGORY_NOT_FOUND: "Catégorie introuvable pour ce tournoi.",
  // Inscriptions
  REGISTRATION_CLOSED: "Les inscriptions sont fermées pour ce tournoi.",
  REGISTRATION_FULL: "Le tournoi est complet.",
  TEAM_NAME_TAKEN: "Ce nom d'équipe est déjà pris dans ce tournoi.",
  PLAYER_COUNT: "Le nombre de joueur·ses ne respecte pas les limites du tournoi.",
  PARENTAL_CONSENT_REQUIRED: "L'autorisation parentale est obligatoire pour les joueur·ses mineur·es.",
  CONSENT_ATTESTATION_REQUIRED:
    "Cochez l'attestation : vous devez détenir l'autorisation écrite du responsable légal de chaque joueur·se mineur·e.",
  IMAGE_CONSENT_REQUIRED: "Le consentement au droit à l'image est obligatoire.",
  TEAM_RENAMED: "Cette équipe a déjà été importée puis renommée.",
  TOO_MANY_TEAMS: "Trop d'équipes dans un même import (200 au maximum).",
  INVALID_PLAYER: "Les informations d'un·e joueur·se sont invalides.",
  INVALID_TEAM: "Les informations de l'équipe sont invalides.",
  AFFILIATION_REQUIRED: "L'affiliation ou la structure est obligatoire pour ce tournoi.",
  IDEMPOTENCY_CONFLICT: "Cette inscription a déjà été envoyée pour un autre tournoi. Rechargez la page.",
  INVALID_REGISTRATION_MODE: "Mode d'inscription invalide.",
  RATE_LIMITED: "Trop de tentatives, réessayez dans quelques minutes.",
  REGISTRATION_BURST:
    "Trop d'inscriptions en peu de temps sur ce tournoi. Réessayez dans une heure ou contactez l'organisateur·rice.",
  ANONYMOUS_SESSION_REQUIRED: "Session expirée : rechargez la page et réessayez.",
  // Joueur·ses seul·es
  FREE_AGENT_UNAVAILABLE:
    "Un·e joueur·se n'est plus disponible (déjà placé·e dans une équipe ou retiré·e). Rechargez la page.",
  INVALID_GROUP: "La composition est invalide : vérifiez les groupes (catégorie, joueur·ses).",
  // Accès staff
  INVALID_TOKEN: "Ce lien d'accès n'est plus valable. Demandez-en un nouveau à l'organisateur.",
  APP_URL_MISSING: "L'adresse de l'application (APP_URL) n'est pas configurée : impossible de créer un lien d'accès.",
  INVALID_TOKEN_HASH: "Lien d'accès invalide.",
  INVALID_TOKEN_ID: "Lien d'accès invalide.",
  INVALID_TOKEN_CIPHERTEXT: "Lien d'accès invalide.",
  INVALID_EXPIRY: "La date d'expiration est invalide.",
  INVALID_ROLE: "Rôle invalide.",
  INVALID_LABEL: "Le libellé est invalide.",
  INVALID_DISPLAY_NAME: "Le prénom affiché est invalide.",
  // Planning de rotation
  SCHEDULE_STALE:
    "Le planning a été modifié ailleurs depuis votre dernier chargement. Rechargez la page avant d'enregistrer.",
  SCHEDULE_INVALID: "Le planning est illisible ou incomplet : régénérez-le ou vérifiez les jours et les blocs.",
  SCHEDULE_EMPTY: "Le planning est vide : il n'y a rien à enregistrer ou à publier.",
  SCHEDULE_NOT_PUBLISHED:
    "Publiez d'abord la dernière version du planning : le tournoi ne démarre qu'avec un planning publié à jour.",
  SCHEDULE_TEAM_INVALID:
    "Une équipe du planning n'est pas planifiable (refusée, en attente, d'un autre tournoi) ou une rencontre n'a pas le bon nombre d'équipes.",
  SCHEDULE_TEAM_TWICE_IN_ROUND: "Une équipe joue deux fois au même tour.",
  SCHEDULE_WORKSHOP_TWICE_IN_ROUND: "Un atelier accueille deux rencontres au même tour.",
  SCHEDULE_CATEGORY_MIX: "Une rencontre ne respecte pas les groupes de rencontre ou les catégories du jour.",
  SCHEDULE_GROUP_SPLIT_DAY: "Les catégories d'un même groupe doivent jouer les mêmes jours.",
  SCHEDULE_WORKSHOP_INVALID:
    "Un atelier du planning n'est pas utilisable ici (hors rotation, hors tournoi, ou pas une rupture).",
  SCHEDULE_TRIO_NOT_ALLOWED:
    "Une rencontre à trois équipes n'est pas permise sur un atelier en duel (règle « versus »).",
  SCHEDULE_DAY_OUT_OF_RANGE: "Un jour du planning est en dehors de la période du tournoi.",
  SCHEDULE_ROUND_OUT_OF_RANGE: "Un tour ou un bloc du planning ne correspond à aucun tour de la rotation.",
  SCHEDULE_RESULTS_LOCKED: "Des résultats sont déjà saisis : le planning ne peut plus être remplacé.",
  SCHEDULE_TOURNAMENT_CLOSED: "Le tournoi est terminé ou archivé : le planning n'est plus modifiable.",
  SCHEDULE_TOURNAMENT_DRAFT: "Le tournoi est encore en brouillon : ouvrez-le avant de publier son planning.",
  SCHEDULE_ROUND_STARTED: "Un tour a commencé pendant le calcul : relancez le recalcul.",
  SCHEDULE_NOTHING_TO_RECALCULATE: "Tous les tours ont commencé : rien à recalculer.",
  // Rencontres entre catégories (groupes de rencontre)
  PLAY_GROUPS_INVALID: "Composition des groupes invalide : chaque catégorie doit appartenir à un seul groupe.",
  PLAY_GROUPS_SCHEDULE_EXISTS:
    "Un planning est enregistré : confirmez sa suppression pour changer les groupes.",
  PLAY_GROUPS_LOCKED:
    "Le tournoi a commencé (résultat saisi ou créneau lancé) : les groupes ne peuvent plus changer.",
  PLAY_GROUPS_CLOSED: "Le tournoi est terminé : les groupes de rencontre ne peuvent plus changer.",
  PLAY_GROUPS_QUALIFIED:
    "Une catégorie de ce groupe est qualifiée pour la phase finale : l'option de fusion ne peut plus changer.",
  PLAN_POSITION_INVALID: "La position sur le plan est invalide : placez l'atelier à l'intérieur de l'image.",
  SITE_PLAN_PATH_INVALID: "Le fichier du plan du site n'appartient pas à ce tournoi.",
  // Logo de structure, affiche (module 7)
  TOURNAMENT_ARCHIVED: "Ce tournoi est archivé : son logo et son affiche ne peuvent plus être modifiés.",
  INVALID_PATH: "Le fichier envoyé n'appartient pas à ce tournoi.",
  LOGO_COPY_FAILED:
    "Tournoi dupliqué, mais le logo de la structure n'a pas pu être recopié : ajoutez-le ci-dessous, rubrique Visuels.",
  // Résultats, table de marque
  RESULTS_CLOSED:
    "La saisie des résultats est fermée : le tournoi n'est pas en cours, ou le planning a été modifié sans être republié.",
  RESULT_VERSION_CONFLICT:
    "Résultat modifié entre-temps : vérifiez le résultat actuel affiché, puis reprenez votre saisie si besoin.",
  RESULT_DEADLINE_PASSED:
    "Le délai de saisie de cette rencontre est passé : demandez à la table de marque de saisir ou corriger le résultat.",
  REASON_REQUIRED: "Le délai de correction est passé : indiquez le motif de la saisie ou de la correction.",
  COACH_CARD_USED: "Cette carte coach a déjà été jouée par cette équipe.",
  RESULT_TEAMS_MISMATCH: "Les équipes saisies ne correspondent pas à celles de la rencontre. Rechargez la page.",
  RESULT_INVALID: "Le résultat saisi est invalide : vérifiez les scores, les points et les cartes.",
  RESULT_INCOMPLETE:
    "Le résultat est incomplet : renseignez chaque équipe (score, réussite ou place) avant de valider.",
  STORY_DISABLED: "Le défi 11 Story n'est pas activé pour ce tournoi.",
  FREE_MATCH_INVALID:
    "Rencontre libre impossible : choisissez un bloc de rupture libre et des équipes présentes d'un même groupe.",
  // Déroulé en direct, ateliers fermés, écran géant
  WORKSHOP_CLOSED:
    "Cet atelier est fermé : ses rencontres ne se saisissent plus. Rouvrez-le depuis la table de marque.",
  CLOSE_REASON_REQUIRED: "Indiquez le motif de la fermeture de l'atelier.",
  LIVE_INVALID_SLOT:
    "Ce créneau ne peut pas être lancé : absent ou modifié dans le planning publié, prévu à plus de 6 h de l'heure actuelle, ou période de phase finale déjà lancée (arrêtez le créneau puis relancez-la), déjà saisie ou qui n'est pas la prochaine, rencontre pas prête ou terminée, ou deux rencontres lancées ensemble avec une équipe commune. Rechargez la page et choisissez un créneau du jour.",
  LIVE_NOT_RUNNING: "Aucun créneau n'est en cours : lancez d'abord un tour ou un bloc.",
  LIVE_NOT_PAUSED: "Le chronomètre n'est pas en pause.",
  DELAY_INVALID:
    "Retard invalide : 6 heures au plus, à partir du début d'un tour ou d'un bloc de ce jour. Rechargez la page.",
  SCREEN_INVALID: "Affichage de l'écran invalide : une annonce doit contenir un texte de 280 caractères au plus.",
  // Phase finale
  CATEGORY_QUALIFIED: "Annulez d'abord la qualification de la catégorie ou d'une catégorie de son groupe de rencontre.",
  FINALS_FORMAT_UNSUPPORTED:
    "Ce format de phase finale ne se qualifie pas ici (aucune phase finale ou format « Personnalisé ») : modifiez-le dans l'onglet Format.",
  FINALS_INVALID_TEAMS:
    "Les qualifiés ne correspondent pas à la catégorie ou au groupe (équipe absente, en double, hors de la catégorie ou du groupe, ou nombre de qualifiés différent du format). Rechargez la page.",
  FINALS_GROUP_OPEN: "Non qualifiable : toutes les rencontres du groupe de rencontre doivent d'abord être saisies.",
  FINAL_STARTED: "La phase finale a commencé : une période a déjà été lancée ou saisie, ou une rencontre est terminée.",
  FINAL_NOT_READY:
    "Rencontre pas prête : ses deux équipes ne sont pas encore connues, ou toutes ses périodes ne sont pas saisies.",
  FINAL_NEXT_STARTED:
    "Correction impossible : la rencontre suivante a déjà commencé. Corrigez d'abord la rencontre suivante ou annulez ses saisies.",
  FINAL_EXTRA_INVALID:
    "Prolongation impossible : elle n'est prévue qu'en cas d'égalité au cumul, une fois toutes les périodes saisies, et une seule fois.",
  FINAL_WINNER_REQUIRED:
    "Égalité au cumul : appliquez la règle d'égalité du tournoi (ajoutez la prolongation si elle est prévue, sinon désignez le vainqueur).",
  CORRECTION_REASON_REQUIRED: "Indiquez le motif de la correction.",
  // Clôture du tournoi (module 6a)
  TOURNAMENT_FINISHED:
    "Le tournoi est terminé : le classement ne peut plus changer (seule la correction d'un score avec motif reste possible, onglet Résultats).",
  CORRECTION_NOT_FINISHED: "La correction avec motif ne concerne qu'un tournoi terminé.",
  CORRECTION_CARDS_LOCKED: "Les cartes coachs ne se corrigent pas après la fin du tournoi.",
  CORRECTION_FINAL_UNDECIDED:
    "Cette correction laisserait la rencontre sans vainqueur : corrigez le score pour qu'une équipe l'emporte.",
  QUALIFICATION_REASON_REQUIRED: "Indiquez le motif : l'équipe désignée n'est pas celle proposée.",
  QUALIFICATION_INVALID_TEAM: "Cette équipe n'appartient pas à la catégorie ou n'a pas pris part au tournoi.",
  QUALIFICATION_CLOSED: "La qualification nationale se décide sur un tournoi terminé, non archivé.",
  NOT_NATIONAL_QUALIFIER: "Ce tournoi n'est pas qualifiant pour la finale nationale.",
  QUALIFICATIONS_EXIST: "Annulez d'abord les qualifications confirmées.",
  // Trophées (module 8)
  TROPHIES_FAILED:
    "Tournoi terminé, mais les trophées n'ont pas pu être enregistrés. Utilisez « Recalculer les trophées » ci-dessous.",
  TROPHIES_RECOMPUTE_FAILED: "Les trophées n'ont pas pu être enregistrés. Réessayez.",
  // Archivage (module 6c)
  ARCHIVED: "Ce tournoi est archivé : il ne peut plus être modifié.",
  // Actions du planning (pas de code de la base)
  SESSION_EXPIRED: "Votre session a expiré : reconnectez-vous dans un autre onglet puis réessayez.",
  SCHEDULE_REQUEST_FAILED:
    "La requête n'a pas abouti (connexion perdue ou serveur indisponible). Votre saisie est conservée sur cette page : réessayez.",
  // Génération dans le navigateur (pas de code de la base)
  NO_ROTATION_WORKSHOP:
    "Aucun atelier n'est en rotation : cochez « En rotation » sur au moins un atelier dans l'onglet Ateliers.",
  GENERATION_FAILED: "La génération a échoué. Réessayez ou modifiez les réponses de l'assistant.",
};

export const TOURNAMENT_GENERIC_ERROR = "Une erreur est survenue, réessayez.";

export function tournamentErrorMessage(code: string): string {
  return Object.hasOwn(MESSAGES, code) ? MESSAGES[code] : TOURNAMENT_GENERIC_ERROR;
}
