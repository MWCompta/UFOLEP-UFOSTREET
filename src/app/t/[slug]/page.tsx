import Link from "next/link";
import { notFound } from "next/navigation";
import { createServerSupabase } from "@/lib/supabase/server";
import { TOURNAMENT_COLUMNS, toTournamentRow } from "@/lib/tournaments/access";
import { isRegistrationOpen } from "@/lib/registration/open";

const dateFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "UTC" });
const formatDay = (ymd: string) => dateFormat.format(new Date(`${ymd}T00:00:00Z`));

export default async function PublicTournamentPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const supabase = await createServerSupabase();
  const { data: row } = await supabase
    .from("tournaments")
    .select(TOURNAMENT_COLUMNS)
    .eq("slug", slug)
    .neq("status", "draft")
    .maybeSingle();
  if (!row) notFound();
  const t = toTournamentRow(row as Record<string, unknown>);

  const [{ data: categories }, { count }] = await Promise.all([
    supabase.from("tournament_categories").select("id, label").eq("tournament_id", t.id).order("sort_order"),
    supabase.from("public_teams").select("id", { count: "exact", head: true }).eq("tournament_id", t.id),
  ]);
  const open = isRegistrationOpen(t, new Date());
  const dates = t.starts_on === t.ends_on ? formatDay(t.starts_on) : `du ${formatDay(t.starts_on)} au ${formatDay(t.ends_on)}`;

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-2xl flex-col gap-6 p-4 md:p-6">
      <header className="flex flex-col gap-2">
        <h1 className="font-heading text-3xl">{t.name}</h1>
        <p>{dates}</p>
        {t.location && <p>{t.location}</p>}
      </header>
      {t.description && <p className="whitespace-pre-line">{t.description}</p>}

      <section aria-labelledby="categories" className="flex flex-col gap-2">
        <h2 id="categories" className="font-heading text-xl">
          Catégories
        </h2>
        {categories && categories.length > 0 ? (
          <ul className="list-disc pl-5">
            {categories.map((c) => (
              <li key={c.id}>{c.label}</li>
            ))}
          </ul>
        ) : (
          <p className="text-muted">Les catégories seront précisées prochainement.</p>
        )}
      </section>

      <p>
        <strong>{count ?? 0}</strong> équipe{(count ?? 0) > 1 ? "s" : ""} confirmée{(count ?? 0) > 1 ? "s" : ""}
      </p>

      {open ? (
        <Link
          href={`/t/${t.slug}/inscription`}
          className="rounded bg-primary px-4 py-3 text-center text-base font-semibold text-on-primary"
        >
          Inscrire une équipe
        </Link>
      ) : (
        <p role="status" className="rounded border border-muted bg-surface p-3 text-sm">
          Les inscriptions ne sont pas ouvertes pour ce tournoi.
        </p>
      )}
    </main>
  );
}
