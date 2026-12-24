/**
 * Qualification nationale (spec module 6a § 5.3) : propositions calculées (`Closure.proposals`) face
 * aux décisions enregistrées (`national_qualifications`), et lectures de l'onglet Résultats. Pur et
 * sans dépendance serveur : utilisé dans le navigateur.
 */
import { z } from "zod";
import { TEAM_STATUSES, type TeamStatus } from "@/domain/tournament/team-status";
import { AFFILIATIONS } from "@/lib/registration/forms";
import type { QualifiedPlayerRow } from "./excel";
import type { NationalProposal } from "./results";

/** Équipe ayant pris part au tournoi (statut `confirmed`, `present` ou `forfeit`). */
export type QualificationTeam = {
  id: string;
  name: string;
  categoryId: string;
  status: TeamStatus;
  /** Joueur·ses en TIPO (titre non valable pour la finale nationale). */
  tipoPlayers: number;
};

export type QualificationDecision = {
  categoryId: string;
  teamId: string;
  /** L'équipe n'est pas celle proposée (motif obligatoire). */
  designated: boolean;
  reason: string | null;
};

export type QualificationRow = {
  categoryId: string;
  /** Équipe proposée (identifiant), null si aucune. */
  proposed: string | null;
  why: NationalProposal["why"];
  decision: Omit<QualificationDecision, "categoryId"> | null;
  /** Confirmation d'une proposition qui a changé depuis (score corrigé après coup). */
  drift: boolean;
  /** Joueur·ses en TIPO de l'équipe confirmée, sinon de l'équipe proposée (0 sans équipe). */
  tipoPlayers: number;
};

export const DRIFT_WARNING = "La proposition a changé depuis la confirmation";
export const NO_PROPOSAL = "Aucune équipe à proposer : désignez l'équipe si besoin.";

/**
 * Avertissement de la ligne d'une catégorie dont l'équipe compte des joueur·ses en TIPO (titre valable
 * en étape départementale, pas pour la finale nationale) ; null sans TIPO. Ne bloque pas la confirmation.
 */
export function tipoWarning(count: number): string | null {
  if (count <= 0) return null;
  return `${count} ${count === 1 ? "joueur·se" : "joueur·ses"} en TIPO : licence ou UFOPASS nécessaire pour la finale nationale.`;
}

/** Joueur·ses en TIPO de l'équipe `teamId` (0 si aucune équipe ou équipe inconnue). */
function tipoOf(teams: QualificationTeam[], teamId: string | null): number {
  return teamId === null ? 0 : (teams.find((t) => t.id === teamId)?.tipoPlayers ?? 0);
}

/** Mention affichée quand aucune équipe n'est proposée. */
export function proposalNote(why: NationalProposal["why"]): string {
  if (why === "tie") return "Égalité à la 1re place : désignez l'équipe";
  if (why === "incomplete") return "Résultats incomplets";
  return NO_PROPOSAL;
}

/**
 * Une ligne par catégorie, dans l'ordre des propositions ; une décision d'une catégorie absente des
 * propositions est gardée à la fin (annulable). Une équipe proposée qui ne pourrait pas être confirmée
 * (pas de la catégorie, forfait, n'a pas pris part) n'est pas proposée. Écart : seulement pour une
 * proposition confirmée telle quelle (une équipe désignée ne l'était déjà pas).
 */
export function qualificationRows(
  proposals: NationalProposal[],
  decisions: QualificationDecision[],
  teams: QualificationTeam[],
): QualificationRow[] {
  const byCategory = new Map(decisions.map((d) => [d.categoryId, d]));
  const decisionOf = (categoryId: string): QualificationRow["decision"] => {
    const d = byCategory.get(categoryId);
    return d ? { teamId: d.teamId, designated: d.designated, reason: d.reason } : null;
  };
  const rows = proposals.map((p): QualificationRow => {
    const team = p.teamId === null ? undefined : teams.find((t) => t.id === p.teamId);
    const proposable = team !== undefined && team.categoryId === p.categoryId && team.status !== "forfeit";
    const proposed = proposable ? team.id : null;
    const decision = decisionOf(p.categoryId);
    return {
      categoryId: p.categoryId,
      proposed,
      why: p.why,
      decision,
      drift: decision !== null && !decision.designated && decision.teamId !== proposed,
      tipoPlayers: tipoOf(teams, decision?.teamId ?? proposed),
    };
  });
  const listed = new Set(proposals.map((p) => p.categoryId));
  for (const d of decisions) {
    if (listed.has(d.categoryId)) continue;
    rows.push({
      categoryId: d.categoryId,
      proposed: null,
      why: null,
      decision: decisionOf(d.categoryId),
      drift: false,
      tipoPlayers: tipoOf(teams, d.teamId),
    });
  }
  return rows;
}

const decisionsSchema = z.array(
  z.object({ category_id: z.string(), team_id: z.string(), designated: z.boolean(), reason: z.string().nullable() }),
);

/** Mention d'une catégorie dont les propositions sont en calcul ou illisibles. */
export const PROPOSAL_UNAVAILABLE = "Proposition indisponible";

/**
 * Propositions en cours de calcul ou illisibles : les décisions enregistrées seules, dans l'ordre des
 * catégories (les autres à la fin), sans proposition ni écart (rien à comparer), toujours annulables.
 */
export function savedDecisionRows(
  decisions: QualificationDecision[],
  categoryIds: string[],
  teams: QualificationTeam[],
): QualificationRow[] {
  const order = new Map(categoryIds.map((id, i) => [id, i]));
  const rank = (d: QualificationDecision) => order.get(d.categoryId) ?? categoryIds.length;
  return [...decisions]
    .sort((a, b) => rank(a) - rank(b))
    .map((d) => ({
      categoryId: d.categoryId,
      proposed: null,
      why: null,
      decision: { teamId: d.teamId, designated: d.designated, reason: d.reason },
      drift: false,
      tipoPlayers: tipoOf(teams, d.teamId),
    }));
}

/**
 * Colonnes lues de `national_qualifications`. `designated = false` est déclaré par le navigateur
 * (proposition calculée côté client) : la base ne vérifie pas que l'équipe était bien la proposée.
 */
export const DECISION_SELECT = "category_id, team_id, designated, reason";

/** Lignes lues (`DECISION_SELECT`) en décisions ; null si leur forme est invalide. */
export function toDecisions(data: unknown): QualificationDecision[] | null {
  const parsed = decisionsSchema.safeParse(data);
  if (!parsed.success) return null;
  return parsed.data.map((d) => ({
    categoryId: d.category_id,
    teamId: d.team_id,
    designated: d.designated,
    reason: d.reason,
  }));
}

const teamsSchema = z.array(
  z.object({
    id: z.string(),
    name: z.string(),
    category_id: z.string(),
    status: z.enum(TEAM_STATUSES),
    players: z.array(z.object({ affiliation: z.enum(AFFILIATIONS) })),
  }),
);

/** Colonnes lues de `teams` (et affiliation des joueur·ses, droits du chargé) pour la qualification. */
export const QUALIFICATION_TEAM_SELECT = "id, name, category_id, status, players(affiliation)";

/** Lignes lues (`QUALIFICATION_TEAM_SELECT`) en équipes ; null si leur forme est invalide. */
export function toQualificationTeams(data: unknown): QualificationTeam[] | null {
  const parsed = teamsSchema.safeParse(data);
  if (!parsed.success) return null;
  return parsed.data.map((t) => ({
    id: t.id,
    name: t.name,
    categoryId: t.category_id,
    status: t.status,
    tipoPlayers: t.players.filter((p) => p.affiliation === "tipo").length,
  }));
}

/** Colonnes lues (`teams` + `players`, droits du chargé) pour l'export des qualifiées. */
export const QUALIFIED_SELECT =
  "name, category_id, players(last_name, first_name, birth_date, street_number, street, postal_code, city, affiliation, licence_number)";

const qualifiedSchema = z.array(
  z.object({
    name: z.string(),
    category_id: z.string(),
    players: z.array(
      z.object({
        last_name: z.string(),
        first_name: z.string(),
        birth_date: z.string(),
        street_number: z.string().nullable(),
        street: z.string(),
        postal_code: z.string(),
        city: z.string(),
        affiliation: z.enum(AFFILIATIONS),
        licence_number: z.string().nullable(),
      }),
    ),
  }),
);

/**
 * Lignes lues (`QUALIFIED_SELECT`) en lignes de l'export des qualifiées : une par jeune, dans l'ordre
 * des catégories (ordre des joueur·ses de la lecture conservé) ; null si leur forme est invalide.
 */
export function toQualifiedRows(data: unknown, categories: { id: string; label: string }[]): QualifiedPlayerRow[] | null {
  const parsed = qualifiedSchema.safeParse(data);
  if (!parsed.success) return null;
  const order = new Map(categories.map((c, i) => [c.id, i]));
  const labels = new Map(categories.map((c) => [c.id, c.label]));
  const rank = (id: string) => order.get(id) ?? categories.length;
  return [...parsed.data]
    .sort((a, b) => rank(a.category_id) - rank(b.category_id))
    .flatMap((t) =>
      t.players.map((p) => ({
        category: labels.get(t.category_id) ?? "",
        team: t.name,
        lastName: p.last_name,
        firstName: p.first_name,
        birthDate: p.birth_date,
        streetNumber: p.street_number,
        street: p.street,
        postalCode: p.postal_code,
        city: p.city,
        affiliation: p.affiliation,
        licenceNumber: p.licence_number,
      })),
    );
}
