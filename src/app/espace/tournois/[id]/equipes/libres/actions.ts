"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { rpcErrorCode } from "@/lib/access-requests/errors";
import { createServerSupabase } from "@/lib/supabase/server";
import { requireTournamentManager } from "@/lib/tournaments/access";
import { tournamentErrorMessage } from "@/lib/tournaments/errors";

const uuid = z.string().uuid();
const groupsSchema = z
  .array(
    z.object({
      categoryId: uuid,
      name: z.string().trim().min(2).max(60),
      members: z.array(uuid).min(1).max(30),
    }),
  )
  .min(1)
  .max(100);

export type CreateFromFreeAgentsResult = { ok: false; error: string };

function libresPath(tournamentId: string) {
  return `/espace/tournois/${tournamentId}/equipes/libres`;
}

/**
 * Valide la composition (groupes proposés puis ajustés par le chargé) : appelle la RPC
 * create_teams_from_free_agents (tout ou rien, droits et disponibilité revérifiés en base).
 * Succès : redirection vers la liste des équipes.
 */
export async function createTeamsFromFreeAgents(tournamentId: string, input: unknown): Promise<CreateFromFreeAgentsResult> {
  const { tournament } = await requireTournamentManager(tournamentId);
  const parsed = groupsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: tournamentErrorMessage("INVALID_GROUP") };

  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc("create_teams_from_free_agents", {
    p_tournament_id: tournament.id,
    p_groups: parsed.data.map((g) => ({ category_id: g.categoryId, name: g.name, members: g.members })),
  });
  if (error) {
    const code = rpcErrorCode(error) || (error.code === "42501" ? "FORBIDDEN" : "");
    return { ok: false, error: tournamentErrorMessage(code) };
  }

  const base = `/espace/tournois/${tournament.id}/equipes`;
  revalidatePath(base, "layout");
  redirect(`${base}?creees=${Number(data) || 0}`);
}

/** Retire une personne de la liste (« withdrawn ») ou la remet disponible (« available »). */
export async function setFreeAgentStatus(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const { tournament } = await requireTournamentManager(id);
  const path = libresPath(tournament.id);
  const agentId = uuid.safeParse(String(formData.get("agentId") ?? ""));
  const status = z.enum(["available", "withdrawn"]).safeParse(String(formData.get("status") ?? ""));
  if (!agentId.success || !status.success) redirect(`${path}?erreur=INVALID_STATUS`);

  // Seules les inscriptions non placées changent de statut (une personne placée dans une
  // équipe se gère depuis l'équipe : supprimer l'équipe la libère).
  const from = status.data === "withdrawn" ? "available" : "withdrawn";
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("free_agents")
    .update({ status: status.data })
    .eq("id", agentId.data)
    .eq("tournament_id", tournament.id)
    .eq("status", from)
    .select("id");
  revalidatePath(path);
  if (error || (data ?? []).length === 0) {
    redirect(`${path}?erreur=${error ? (error.code === "42501" ? "FORBIDDEN" : "FREE_AGENT_UNAVAILABLE") : "FREE_AGENT_UNAVAILABLE"}`);
  }
  redirect(`${path}?ok=1`);
}
