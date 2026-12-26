import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { ScoreTable } from "@/components/results/ScoreTable";
import { loadTablePage } from "@/lib/results/load";
import { createServerSupabase } from "@/lib/supabase/server";
import { tournamentErrorMessage } from "@/lib/tournaments/errors";
import { STAFF_ROLES } from "@/lib/tournaments/staff";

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

function Shell({ back, children }: { back: { href: string; label: string }; children: React.ReactNode }) {
  return (
    <main className="panel mx-auto my-4 flex w-[calc(100%-1.5rem)] max-w-6xl flex-col gap-4 p-4 md:my-8 md:p-6">
      <Link href={back.href} className="text-sm text-primary underline">
        {back.label}
      </Link>
      <h1 className="font-heading text-3xl">Table de marque</h1>
      {children}
    </main>
  );
}

function Notice({ children, alert = false }: { children: React.ReactNode; alert?: boolean }) {
  return (
    <p role={alert ? "alert" : "status"} className="rounded border border-muted bg-surface p-3 text-sm">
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
      {tournaments.length > 1 && (
        <nav aria-label="Tournois" className="flex flex-wrap gap-2 text-sm">
          {tournaments.map(([id, name]) => (
            <Link
              key={id}
              href={`/staff/table?t=${id}`}
              aria-current={id === tournamentId ? "page" : undefined}
              className={id === tournamentId ? "font-semibold underline" : "text-primary underline"}
            >
              {name}
            </Link>
          ))}
        </nav>
      )}
      <p className="text-sm text-muted">{tournamentName}</p>
    </>
  );

  const loaded = await loadTablePage(tournamentId);
  if (!loaded.ok)
    return (
      <Shell back={back}>
        {header}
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
      <Shell back={back}>
        {header}
        <Notice>
          {page.status === "archived"
            ? "Le tournoi est archivé."
            : "La table de marque ouvrira quand l'organisation aura démarré le tournoi."}
        </Notice>
      </Shell>
    );

  return (
    <Shell back={back}>
      {header}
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
