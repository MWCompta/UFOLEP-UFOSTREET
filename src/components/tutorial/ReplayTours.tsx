import Link from "next/link";
import { buttonClass } from "@/components/ui/Button";
import { canManageTournaments } from "@/content/tutorial/tours";
import { isArchitect, type SessionUser } from "@/lib/auth/session-model";
import { createServerSupabase } from "@/lib/supabase/server";
import { managedCommitteeIds } from "@/lib/tournaments/access";

/** Tournoi géré le plus récent (même ordre que « Mes tournois ») : là où rejouer « premier tournoi ». */
async function latestManagedTournamentId(user: SessionUser): Promise<string | null> {
  const committeeIds = managedCommitteeIds(user);
  if (!isArchitect(user) && committeeIds.length === 0) return null;
  const supabase = await createServerSupabase();
  let query = supabase.from("tournaments").select("id").order("starts_on", { ascending: false }).limit(1);
  if (!isArchitect(user)) query = query.in("committee_id", committeeIds);
  const { data } = await query.maybeSingle();
  return data?.id ?? null;
}

/**
 * Boutons « Revoir… » de la page Aide (spec module 9 § 6) : chaque lien ouvre la page du parcours
 * avec `?visite=<parcours>`, qui le rejoue sans rien enregistrer. « Premier tournoi » : qui peut
 * gérer des tournois ; « Administration » : architecte.
 */
export async function ReplayTours({ user }: { user: SessionUser }) {
  const canManage = canManageTournaments(user);
  const tournamentId = canManage ? await latestManagedTournamentId(user) : null;
  return (
    <section aria-labelledby="revoir-visites-titre" className="panel flex flex-col gap-4 p-5">
      <h2 id="revoir-visites-titre" className="font-heading text-3xl leading-none font-normal">
        Revoir le didacticiel
      </h2>
      <ul className="flex flex-wrap items-start gap-4">
        <li>
          <Link href="/espace?visite=decouverte" className={buttonClass("neutral")}>
            Revoir la découverte
          </Link>
        </li>
        {canManage && (
          <li className="flex flex-col gap-1.5">
            {tournamentId ? (
              <Link href={`/espace/tournois/${tournamentId}/infos?visite=premier_tournoi`} className={buttonClass("neutral")}>
                Revoir le premier tournoi
              </Link>
            ) : (
              <>
                <button type="button" disabled aria-describedby="revoir-tournoi-aide" className={buttonClass("neutral")}>
                  Revoir le premier tournoi
                </button>
                <p id="revoir-tournoi-aide" className="text-sm">
                  Créez d&apos;abord un tournoi.
                </p>
              </>
            )}
          </li>
        )}
        {isArchitect(user) && (
          <li>
            <Link href="/admin/demandes?visite=administration" className={buttonClass("neutral")}>
              Revoir l&apos;administration
            </Link>
          </li>
        )}
      </ul>
    </section>
  );
}
