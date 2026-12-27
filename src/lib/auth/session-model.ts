export type AppRole = "architect" | "committee_manager" | "tournament_manager" | "staff";

export type SessionUser = {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  roles: { role: AppRole; committeeId: string | null; tournamentId: string | null }[];
};

export type ProfileRow = {
  id: string;
  email: string | null;
  first_name: string | null;
  last_name: string | null;
};

export type RoleRow = {
  role: AppRole;
  committee_id: string | null;
  tournament_id: string | null;
};

export function toSessionUser(profile: ProfileRow, roleRows: RoleRow[]): SessionUser {
  return {
    id: profile.id,
    email: profile.email ?? "",
    firstName: profile.first_name,
    lastName: profile.last_name,
    roles: roleRows.map((r) => ({
      role: r.role,
      committeeId: r.committee_id,
      tournamentId: r.tournament_id,
    })),
  };
}

export function isArchitect(user: SessionUser): boolean {
  return user.roles.some((r) => r.role === "architect");
}

/** Rôle de gestion (architecte, responsable de comité, chargé·e de tournoi) : ouvre l'aide et le didacticiel ; pas le staff seul. */
export function hasManagerRole(user: SessionUser): boolean {
  return user.roles.some((r) => r.role === "architect" || r.role === "committee_manager" || r.role === "tournament_manager");
}

export function homePathFor(user: SessionUser): string {
  return isArchitect(user) ? "/admin/demandes" : "/espace";
}
