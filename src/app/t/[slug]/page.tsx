import Link from "next/link";
import { notFound } from "next/navigation";
import { PublicResults } from "@/components/closure/PublicResults";
import { FinalsLink } from "@/components/finals/FinalsLink";
import { PageViewPing } from "@/components/stats/PageViewPing";
import { createServerSupabase } from "@/lib/supabase/server";
import { TOURNAMENT_COLUMNS, toTournamentRow, type TournamentRow } from "@/lib/tournaments/access";
import { isRegistrationOpen } from "@/lib/registration/open";
import { publicPeriod } from "@/lib/tournaments/upcoming";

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
  if (t.status === "finished" || t.status === "archived") return <FinishedTournamentPage t={t} />;

  const [{ data: categories }, { count }, { data: published }] = await Promise.all([
    supabase.from("tournament_categories").select("id, label").eq("tournament_id", t.id).order("sort_order"),
    supabase.from("public_teams").select("id", { count: "exact", head: true }).eq("tournament_id", t.id),
    supabase.rpc("public_schedule", { p_slug: t.slug }),
  ]);
  const open = isRegistrationOpen(t, new Date());
  const dates = publicPeriod(t.starts_on, t.ends_on);
  const teams = count ?? 0;

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 px-3 py-6 sm:px-4 md:py-10">
      <PageViewPing slug={t.slug} />
      <header className="bg-street-dark flex flex-col gap-3 rounded-lg border-b-4 border-secondary p-5 text-on-primary sm:p-8">
        <p className="self-start bg-secondary px-2 pt-0.5 font-heading text-lg tracking-widest text-on-secondary uppercase">
          UFO Street League
        </p>
        <h1 className={`${t.name.length <= 40 ? "text-grunge " : ""}text-5xl break-words sm:text-6xl`}>{t.name}</h1>
        <p className="text-lg font-semibold">{dates}</p>
        {t.location && <p>{t.location}</p>}
      </header>

      <div className="panel flex flex-col gap-6 p-5 sm:p-8">
        {t.description && <p className="whitespace-pre-line">{t.description}</p>}

        <section aria-labelledby="categories" className="flex flex-col gap-2">
          <h2 id="categories" className="text-3xl">
            Catégories
          </h2>
          {categories && categories.length > 0 ? (
            <ul className="flex flex-wrap gap-2">
              {categories.map((c) => (
                <li key={c.id} className="rounded border border-text px-3 py-1 text-sm font-semibold">
                  {c.label}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted">Les catégories seront précisées prochainement.</p>
          )}
        </section>

        <p className="flex items-baseline gap-2">
          <strong className="font-heading text-4xl leading-none">{teams}</strong>
          <span>
            équipe{teams > 1 ? "s" : ""} confirmée{teams > 1 ? "s" : ""}
          </span>
        </p>

        {published != null && (
          <nav aria-label="Planning et classement" className="grid gap-3 sm:grid-cols-2">
            <Link
              href={`/t/${t.slug}/planning`}
              className="rounded border-2 border-text px-4 py-3 text-center font-heading text-2xl tracking-wide uppercase hover:bg-surface"
            >
              Planning
            </Link>
            <Link
              href={`/t/${t.slug}/classement`}
              className="rounded border-2 border-text px-4 py-3 text-center font-heading text-2xl tracking-wide uppercase hover:bg-surface"
            >
              Classement
            </Link>
            <FinalsLink
              slug={t.slug}
              className="rounded border-2 border-text px-4 py-3 text-center font-heading text-2xl tracking-wide uppercase hover:bg-surface sm:col-span-2"
            />
            <Link
              href={`/t/${t.slug}/statistiques`}
              className="rounded border-2 border-text px-4 py-3 text-center font-heading text-2xl tracking-wide uppercase hover:bg-surface sm:col-span-2"
            >
              Statistiques
            </Link>
            <Link
              href={`/t/${t.slug}/ecran`}
              className="text-sm text-muted underline sm:col-span-2 sm:justify-self-end"
            >
              Écran géant
            </Link>
          </nav>
        )}

        {open ? (
          <Link
            href={`/t/${t.slug}/inscription`}
            className="rounded bg-secondary px-4 py-3 text-center font-heading text-2xl tracking-wide text-on-secondary uppercase shadow hover:brightness-95"
          >
            S&apos;inscrire
          </Link>
        ) : (
          <p role="status" className="rounded border border-muted bg-surface p-3 text-sm">
            Les inscriptions ne sont pas ouvertes pour ce tournoi.
          </p>
        )}
      </div>
    </main>
  );
}

/**
 * Tournoi terminé ou archivé (spec module 6a § 5.1) : l'accueil devient la page de résultats. Le
 * serveur ne lit que le tournoi et ses catégories ; résultats lus et calculés dans le navigateur.
 */
async function FinishedTournamentPage({ t }: { t: TournamentRow }) {
  const supabase = await createServerSupabase();
  const { data: categories, error } = await supabase
    .from("tournament_categories")
    .select("id, label")
    .eq("tournament_id", t.id)
    .order("sort_order");
  if (error) console.error("tournament_categories", error.message);

  return (
    <main className="mx-auto flex w-full max-w-3xl min-w-0 flex-1 flex-col gap-4 px-3 py-6 sm:px-4 md:py-10">
      <PageViewPing slug={t.slug} />
      <header className="bg-street-dark flex flex-col gap-3 rounded-lg border-b-4 border-secondary p-5 text-on-primary sm:p-8">
        <p className="self-start bg-secondary px-2 pt-0.5 font-heading text-lg tracking-widest text-on-secondary uppercase">
          UFO Street League
        </p>
        <h1 className={`${t.name.length <= 40 ? "text-grunge " : ""}text-5xl break-words sm:text-6xl`}>{t.name}</h1>
        <p className="text-lg font-semibold">{publicPeriod(t.starts_on, t.ends_on)}</p>
        {t.location && <p>{t.location}</p>}
        <p className="self-start rounded border border-on-primary px-2 py-0.5 font-heading text-lg tracking-wide uppercase">
          Terminé
        </p>
      </header>

      <div className="panel flex min-w-0 flex-col gap-6 p-5 sm:p-8">
        {error ? (
          <p role="alert" className="rounded border border-primary p-3">
            Les résultats ne peuvent pas être chargés pour le moment. Réessayez plus tard.
          </p>
        ) : (
          <PublicResults slug={t.slug} finalsFormat={t.finals.format} categories={categories ?? []} />
        )}
        <nav aria-label="Planning et statistiques" className="flex flex-wrap justify-end gap-4 text-sm">
          <Link href={`/t/${t.slug}/statistiques`} className="text-muted underline">
            Statistiques
          </Link>
          <Link href={`/t/${t.slug}/planning`} className="text-muted underline">
            Planning
          </Link>
        </nav>
      </div>
    </main>
  );
}
