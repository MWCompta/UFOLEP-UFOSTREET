import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getSessionUser } from "@/lib/auth/session";
import { isArchitect } from "@/lib/auth/session-model";
import { createServerSupabase } from "@/lib/supabase/server";
import { signOut } from "@/app/(site)/connexion/actions";

async function AccessRequestState({ userId }: { userId: string }) {
  const supabase = await createServerSupabase();
  const { data } = await supabase
    .from("access_requests")
    .select("status, decision_note, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (data?.status === "pending") {
    return <p>Votre demande d&apos;accès est en attente de validation.</p>;
  }
  if (data?.status === "rejected") {
    return (
      <div className="flex flex-col gap-2">
        <p>Votre demande d&apos;accès a été refusée.</p>
        {data.decision_note && <p className="text-muted">Motif : {data.decision_note}</p>}
        <Link href="/demande-acces" className="text-primary underline">
          Déposer une nouvelle demande
        </Link>
      </div>
    );
  }
  return (
    <p>
      Vous n&apos;avez pas encore d&apos;accès organisateur.{" "}
      <Link href="/demande-acces" className="text-primary underline">
        Demander un accès
      </Link>
    </p>
  );
}

type SearchParams = Promise<{ supprime?: string }>;

async function EspaceContent({ searchParams }: { searchParams: SearchParams }) {
  const user = await getSessionUser();
  if (!user) redirect("/connexion");

  const isTournamentManager =
    isArchitect(user) || user.roles.some((r) => r.role === "tournament_manager");
  const seasonAccess =
    isArchitect(user) ||
    user.roles.some((r) => (r.role === "committee_manager" || r.role === "tournament_manager") && r.committeeId !== null);
  const { supprime } = await searchParams;
  const name = [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email;

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-heading text-3xl">Mon espace</h1>
        <form action={signOut}>
          <button type="submit" className="rounded border border-primary px-3 py-1 text-primary">
            Se déconnecter
          </button>
        </form>
      </header>
      <p className="text-muted">Connecté·e : {name}</p>
      {supprime === "1" && (
        <p role="status" className="rounded border border-primary bg-surface p-3 text-sm">
          Tournoi supprimé.
        </p>
      )}

      {isArchitect(user) && (
        <Link href="/admin/demandes" className="text-primary underline">
          Administration de la plateforme
        </Link>
      )}

      {isTournamentManager && (
        <section className="flex flex-col gap-2">
          <h2 className="font-heading text-xl">Mes tournois</h2>
          <Link href="/espace/tournois" className="text-primary underline">
            Gérer mes tournois
          </Link>
        </section>
      )}

      {seasonAccess && (
        <section className="flex flex-col gap-2">
          <h2 className="font-heading text-xl">Saison</h2>
          <Link href="/espace/saison" className="text-primary underline">
            Tableau de bord de la saison
          </Link>
        </section>
      )}

      {user.roles.length === 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="font-heading text-xl">Demande d&apos;accès</h2>
          <AccessRequestState userId={user.id} />
        </section>
      )}
    </>
  );
}

export default function EspacePage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <main className="panel mx-auto my-4 flex w-[calc(100%-1.5rem)] max-w-2xl flex-col gap-6 p-4 md:my-8 md:p-6">
      <Suspense fallback={<p>Chargement…</p>}>
        <EspaceContent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
