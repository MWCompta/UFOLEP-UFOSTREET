import type { Metadata } from "next";
import { z } from "zod";
import { ScoreTable } from "@/components/results/ScoreTable";
import { loadTablePage } from "@/lib/results/load";
import { createServerSupabase } from "@/lib/supabase/server";
import { tournamentErrorMessage } from "@/lib/tournaments/errors";
import { STAFF_ROLES } from "@/lib/tournaments/staff";
import { NOTICE } from "@/components/espace/TournamentFlash";
import { StaffBand, TournamentSwitch } from "../StaffBand";

export const metadata: Metadata = {
  title: "Table de marque",
  robots: { index: false, follow: false },
};

const accessSchema = z.object({
  tournament_id: z.string().uuid(),
  tournament_name: z.string(),
  staff_role: z.enum(STAFF_ROLES),
});

const TABLE_ROLES: readonly string[] = ["scorekeeper", "full"];

function Shell({
  back,
  band,
  children,
}: {
  back: { href: string; label: string };
  band?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <main className="flex flex-1 flex-col">
      <StaffBand back={back} title="Table de marque">
        {band}
      </StaffBand>
      <div className="mx-auto flex w-full max-w-6xl min-w-0 flex-col gap-4 px-3 pt-5 pb-14 sm:px-4">{children}</div>
    </main>
  );
}

function Notice({ children, alert = false }: { children: React.ReactNode; alert?: boolean }) {
  return (
    <p role={alert ? "alert" : "status"} className={alert ? NOTICE.alert : NOTICE.info}>
      {children}
    </p>
  );
}

/**
 * Table de marque (`/staff/table?t=<tournoi>`) : staff `scorekeeper` / `full`
 * (session anonyme) ou chargé du tournoi. Le serveur ne charge que le planning
 * publié, les réglages et les barèmes ; les résultats sont lus par le navigateur.
 */
export default async function TablePage({ searchParams }: { searchParams: Promise<{ t?: string }> }) {
  const { t } = await searchParams;
  const supabase = await createServerSupabase();
  const { data: auth } = await supabase.auth.getUser();
  const staffBack = { href: "/staff", label: "Accès staff" };

  let tournamentId: string;
  let tournamentName: string;
  let back = staffBack;
  let tournaments: [string, string][] = [];
  if (auth.user?.is_anonymous) {
    const { data } = await supabase.rpc("staff_context");
    const parsed = z.array(accessSchema.passthrough()).safeParse(data ?? []);
    const accesses = parsed.success ? parsed.data.filter((a) => TABLE_ROLES.includes(a.staff_role)) : [];
    if (accesses.length === 0)
      return (
        <Shell back={staffBack}>
          <Notice alert>Aucun accès table de marque actif.</Notice>
        </Shell>
      );
    tournaments = [...new Map(accesses.map((a) => [a.tournament_id, a.tournament_name])).entries()];
    tournamentId = tournaments.some(([id]) => id === t) ? (t as string) : tournaments[0][0];
    tournamentName = tournaments.find(([id]) => id === tournamentId)?.[1] ?? "";
  } else {
    // Chargé du tournoi (compte nommé) : droit vérifié en base.
    const id = z.string().uuid().safeParse(t);
    const allowed =
      auth.user && id.success
        ? (await supabase.rpc("can_manage_tournament", { p_tournament_id: id.data })).data === true
        : false;
    if (!allowed || !id.success)
      return (
        <Shell back={{ href: "/", label: "Accueil" }}>
          <Notice alert>Accès réservé à la table de marque et au chargé du tournoi.</Notice>
        </Shell>
      );
    tournamentId = id.data;
    back = { href: `/espace/tournois/${tournamentId}/planning`, label: "Planning du tournoi" };
    const { data } = await supabase.from("tournaments").select("name").eq("id", tournamentId).maybeSingle();
    tournamentName = (data as { name: string } | null)?.name ?? "";
  }

  const header = (
    <>
      <p className="text-base font-semibold break-words text-secondary">{tournamentName}</p>
      <TournamentSwitch tournaments={tournaments} current={tournamentId} href={(id) => `/staff/table?t=${id}`} />
    </>
  );

  const loaded = await loadTablePage(tournamentId);
  if (!loaded.ok)
    return (
      <Shell back={back} band={header}>
        <Notice alert>
          {loaded.code === "RESULTS_CLOSED"
            ? "Le planning n'est pas encore publié : rien à suivre pour l'instant."
            : tournamentErrorMessage(loaded.code)}
        </Notice>
      </Shell>
    );
  const page = loaded.page;
  if (page.status !== "in_progress" && page.status !== "finished")
    return (
      <Shell back={back} band={header}>
        <Notice>
          {page.status === "archived"
            ? "Le tournoi est archivé."
            : "La table de marque ouvrira quand l'organisation aura démarré le tournoi."}
        </Notice>
      </Shell>
    );

  return (
    <Shell back={back} band={header}>
      <ScoreTable
        tournamentId={tournamentId}
        slug={page.slug}
        snapshot={page.snapshot}
        settings={page.settings}
        rules={page.rules}
        finals={page.finals}
        readOnly={page.status === "finished"}
      />
    </Shell>
  );
}
