import { setTeamStatus } from "@/app/(tournoi)/espace/tournois/[id]/equipes/actions";
import { Button, type ButtonVariant } from "@/components/ui/Button";
import { STATUS_ACTIONS, TEAM_STATUS_LABELS, type TeamStatus } from "@/lib/tournaments/teams";

/** Action « positive » (confirmer, présente) en noir ; les autres sur blanc, « Refuser » en rouge. */
const variantFor = (to: TeamStatus): ButtonVariant => (to === "confirmed" || to === "present" ? "secondary" : "neutral");

/** Actions de statut pertinentes pour le statut courant (RPC set_team_status). */
export function TeamStatusButtons({
  tournamentId,
  teamId,
  teamName,
  status,
  from,
}: {
  tournamentId: string;
  teamId: string;
  teamName: string;
  status: TeamStatus;
  from: "liste" | "fiche";
}) {
  const actions = STATUS_ACTIONS[status];
  if (actions.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={`Statut de l'équipe ${teamName} : ${TEAM_STATUS_LABELS[status]}`}>
      {actions.map((a) => (
        <form key={a.to} action={setTeamStatus}>
          <input type="hidden" name="id" value={tournamentId} />
          <input type="hidden" name="teamId" value={teamId} />
          <input type="hidden" name="status" value={a.to} />
          <input type="hidden" name="from" value={from === "fiche" ? "fiche" : "liste"} />
          <Button variant={variantFor(a.to)} className={`px-3! text-lg! ${a.to === "rejected" ? "border-accent! text-accent" : ""}`}>
            {a.label}
            <span className="sr-only"> : {teamName}</span>
          </Button>
        </form>
      ))}
    </div>
  );
}
