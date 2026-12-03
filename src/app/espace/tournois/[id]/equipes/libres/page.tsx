import Link from "next/link";
import { TeamProposal } from "@/components/espace/TeamProposal";
import { TournamentFlash } from "@/components/espace/TournamentFlash";
import { Button } from "@/components/ui/Button";
import { createServerSupabase } from "@/lib/supabase/server";
import { requireTournamentManager } from "@/lib/tournaments/access";
import { setFreeAgentStatus } from "./actions";

type AgentRow = {
  id: string;
  category_id: string;
  first_name: string;
  last_name: string;
  birth_date: string;
  contact_name: string;
  gender: "F" | "M" | "X" | null;
  status: "available" | "assigned" | "withdrawn";
  created_at: string;
};

const STATUS_LABELS = { available: "Disponible", assigned: "Placé·e", withdrawn: "Retiré·e" } as const;

function ageOn(birthDate: string, day: string): number {
  const b = new Date(birthDate);
  const d = new Date(day);
  let age = d.getUTCFullYear() - b.getUTCFullYear();
  if (d.getUTCMonth() < b.getUTCMonth() || (d.getUTCMonth() === b.getUTCMonth() && d.getUTCDate() < b.getUTCDate())) age -= 1;
  return age;
}

export default async function FreeAgentsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ erreur?: string; ok?: string }>;
}) {
  const { id } = await params;
  const { erreur, ok } = await searchParams;
  const { tournament: t } = await requireTournamentManager(id);

  const supabase = await createServerSupabase();
  const [cats, agentsRes, teamsRes] = await Promise.all([
    supabase.from("tournament_categories").select("id, label").eq("tournament_id", id).order("sort_order"),
    supabase
      .from("free_agents")
      .select("id, category_id, first_name, last_name, birth_date, contact_name, gender, status, created_at")
      .eq("tournament_id", id)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true }),
    supabase.from("teams").select("name").eq("tournament_id", id),
  ]);
  const categories = (cats.data ?? []) as { id: string; label: string }[];
  const agents = (agentsRes.data ?? []) as AgentRow[];
  const existingNames = ((teamsRes.data ?? []) as { name: string }[]).map((tm) => tm.name);
  const open = !["draft", "finished", "archived"].includes(t.status);
  const available = agents.filter((a) => a.status === "available");
  const { minPlayers, maxPlayers } = t.settings.registration;

  return (
    <>
      <TournamentFlash erreur={erreur} ok={ok} />
      <Link href={`/espace/tournois/${t.id}/equipes`} className="text-sm text-primary underline">
        Retour aux équipes
      </Link>
      <h2 className="font-heading text-xl">Joueur·ses seul·es ({available.length} disponible{available.length > 1 ? "s" : ""})</h2>
      <p className="text-sm text-muted">
        Personnes inscrites sans équipe. « Proposer des équipes » les regroupe automatiquement par catégorie (au moins{" "}
        {minPlayers} par équipe quand c&apos;est possible, {maxPlayers} au plus) ; vous ajustez ensuite la composition avant de la
        valider. Les équipes créées sont confirmées et ne comptent pas dans le plafond d&apos;équipes.
      </p>

      {agents.length === 0 ? (
        <p role="status" className="rounded border border-muted bg-surface p-3 text-sm">
          Aucune inscription individuelle pour le moment.
        </p>
      ) : (
        categories.map((c) => {
          const rows = agents.filter((a) => a.category_id === c.id);
          if (rows.length === 0) return null;
          return (
            <section key={c.id} aria-labelledby={`cat-${c.id}`} className="flex flex-col gap-2">
              <h3 id={`cat-${c.id}`} className="font-heading text-lg">
                {c.label} ({rows.filter((r) => r.status === "available").length} disponible
                {rows.filter((r) => r.status === "available").length > 1 ? "s" : ""})
              </h3>
              <ul className="flex flex-col gap-2">
                {rows.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-muted bg-surface p-3">
                    <p className="text-sm">
                      <span className="font-semibold">
                        {a.first_name} {a.last_name}
                      </span>{" "}
                      · {ageOn(a.birth_date, t.starts_on)} ans
                      {a.gender ? ` · ${a.gender}` : ""}
                    </p>
                    <div className="flex items-center gap-2">
                      <span className="rounded border border-primary px-2 py-0.5 text-sm text-primary">{STATUS_LABELS[a.status]}</span>
                      {a.status !== "assigned" && (
                        <form action={setFreeAgentStatus}>
                          <input type="hidden" name="id" value={t.id} />
                          <input type="hidden" name="agentId" value={a.id} />
                          <input type="hidden" name="status" value={a.status === "available" ? "withdrawn" : "available"} />
                          <Button variant="secondary" className="px-2 py-1">
                            {a.status === "available" ? "Retirer" : "Remettre disponible"}
                            <span className="sr-only">
                              {" "}
                              : {a.first_name} {a.last_name}
                            </span>
                          </Button>
                        </form>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          );
        })
      )}

      {available.length > 0 &&
        (open ? (
          <TeamProposal
            tournamentId={t.id}
            categories={categories}
            agents={available.map((a) => ({
              id: a.id,
              categoryId: a.category_id,
              label: `${a.first_name} ${a.last_name}`,
              isMinor: ageOn(a.birth_date, t.starts_on) < 18,
              contactName: a.contact_name,
            }))}
            minPlayers={minPlayers}
            maxPlayers={maxPlayers}
            existingNames={existingNames}
          />
        ) : (
          <p role="status" className="rounded border border-muted bg-surface p-3 text-sm">
            La composition d&apos;équipes n&apos;est pas possible pour un tournoi en brouillon, terminé ou archivé.
          </p>
        ))}
    </>
  );
}
