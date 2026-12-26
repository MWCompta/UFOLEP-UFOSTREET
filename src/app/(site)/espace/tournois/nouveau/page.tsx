import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { CreateTournamentForm, type CommitteeOption } from "@/components/espace/CreateTournamentForm";
import { PageHero } from "@/components/ui/PageHero";
import { getSessionUser } from "@/lib/auth/session";
import { isArchitect } from "@/lib/auth/session-model";
import { managedCommitteeIds } from "@/lib/tournaments/access";
import { createServerSupabase } from "@/lib/supabase/server";

async function NewContent() {
  const user = await getSessionUser();
  if (!user) redirect("/connexion");
  const architect = isArchitect(user);
  const committeeIds = managedCommitteeIds(user);
  if (!architect && committeeIds.length === 0) redirect("/espace");

  const supabase = await createServerSupabase();
  let query = supabase.from("committees").select("id, code, name").eq("is_active", true);
  if (!architect) query = query.in("id", committeeIds);
  const { data } = await query;
  const committees = ((data ?? []) as CommitteeOption[]).sort((a, b) =>
    a.code.localeCompare(b.code, "fr", { numeric: true }),
  );

  return <CreateTournamentForm committees={committees} />;
}

export default function NouveauTournoiPage() {
  return (
    <main className="flex flex-1 flex-col">
      <PageHero
        title={
          <>
            Nouveau <span className="text-secondary">UFOSTREET</span>
          </>
        }
      >
        <Link href="/espace/tournois" className="font-semibold text-secondary underline">
          <span aria-hidden="true">←</span> Mes tournois
        </Link>
      </PageHero>
      <div className="mx-auto w-full max-w-6xl px-4 pt-9 pb-14">
        <Suspense fallback={<p>Chargement…</p>}>
          <NewContent />
        </Suspense>
      </div>
    </main>
  );
}
