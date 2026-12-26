import Link from "next/link";
import { HeroSlides } from "@/components/theme/HeroSlides";
import { StructureImage } from "@/components/theme/StructureImage";
import { Wordmark } from "@/components/theme/Wordmark";
import { SectionTitle } from "@/components/ui/SectionTitle";
import { StatusTag } from "@/components/ui/StatusTag";
import { BRAND } from "@/lib/brand/assets";
import { isSignedIn } from "@/lib/auth/session";
import { createServerSupabase } from "@/lib/supabase/server";
import { loadSiteTheme, programAssetUrl, programLogoUrl } from "@/lib/theme/program-theme";
import { UPCOMING_STATUSES, dateBadge, parisToday, publicPeriod } from "@/lib/tournaments/upcoming";
import { fallbackPhoto } from "@/lib/visuals/fallback-photo";
import { visualPublicUrl } from "@/lib/visuals/paths";

type Upcoming = {
  id: string;
  slug: string;
  name: string;
  starts_on: string;
  ends_on: string;
  location: string;
  status: (typeof UPCOMING_STATUSES)[number];
  poster_image_path: string | null;
};

/** Tournois publiés à venir ou en cours (lecture soumise à la RLS ; brouillons exclus explicitement). */
async function loadUpcoming(): Promise<Upcoming[]> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) return [];
  try {
    const supabase = await createServerSupabase();
    const { data, error } = await supabase
      .from("tournaments")
      .select("id, slug, name, starts_on, ends_on, location, status, poster_image_path")
      .in("status", UPCOMING_STATUSES)
      .gte("ends_on", parisToday(new Date()))
      .order("starts_on", { ascending: true })
      .limit(12);
    if (error) return [];
    return (data ?? []) as Upcoming[];
  } catch {
    return [];
  }
}

const PROGRAM = ["Foot à 5 sur city stade", "Défis sport et citoyenneté", "Cultures urbaines et freestyle"] as const;

const STEPS = [
  { title: "Trouve ton tournoi", text: "Choisis un tournoi près de chez toi dans la liste ci-dessus." },
  { title: "Inscris ton équipe", text: "Le responsable remplit le formulaire en ligne : joueur·ses, catégorie, contact." },
  { title: "Viens jouer", text: "Matchs, défis et cultures urbaines : le jour J, on fait vivre le ballon !" },
] as const;

export default async function Home() {
  const [theme, signedIn, tournaments] = await Promise.all([loadSiteTheme(), isSignedIn(), loadUpcoming()]);
  const logoUrl = programLogoUrl(theme.logoPath);
  const heroUrls = theme.heroImages.map(programAssetUrl).filter((u): u is string => u !== null);

  return (
    <main className="flex flex-1 flex-col">
      <section
        aria-labelledby="accueil-titre"
        className="bg-street-dark relative isolate flex min-h-[78svh] items-end overflow-hidden text-on-primary"
      >
        <HeroSlides urls={heroUrls} />
        {/* Voile sombre : le texte reste lisible quelle que soit la photo. */}
        <div
          aria-hidden="true"
          className={`absolute inset-0 -z-10 ${heroUrls.length > 0 ? "bg-linear-to-t from-primary via-primary/80 to-primary/40" : ""}`}
        />
        <aside
          aria-label="Au programme"
          className="absolute top-1/2 right-[max(1rem,calc((100vw-72rem)/2+1rem))] hidden w-80 -translate-y-1/2 rotate-3 rounded bg-secondary p-6 text-on-secondary shadow-2xl lg:block"
        >
          <p className="font-heading text-4xl uppercase leading-none">Au programme</p>
          <ul className="mt-4 flex flex-col gap-2 font-heading text-2xl uppercase">
            {PROGRAM.map((item) => (
              <li key={item} className="border-t-2 border-on-secondary pt-2">
                {item}
              </li>
            ))}
          </ul>
        </aside>
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-16 pb-12 sm:pb-16">
          {logoUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logoUrl} alt="Logo UFO Street League" className="h-16 w-auto self-start sm:h-20" />
          )}
          <h1 id="accueil-titre" className="normal-case">
            <Wordmark size="xl" />
          </h1>
          <p className="max-w-xl text-lg sm:text-xl">
            Tournois de foot de rue, défis et cultures urbaines, au cœur des quartiers et des villages avec l&apos;UFOLEP.
          </p>
          <p className="self-start rotate-[-2deg] border-2 border-on-primary px-3 pt-1 font-heading text-3xl uppercase tracking-wide sm:text-4xl">
            Fais vivre le ballon
          </p>
          <div className="flex flex-col gap-3 sm:flex-row">
            <a
              href="#tournois"
              className="rounded bg-secondary px-6 py-3 text-center font-heading text-2xl uppercase tracking-wide text-on-secondary shadow-lg hover:brightness-95"
            >
              Voir les tournois
            </a>
            <Link
              href={signedIn ? "/espace" : "/demande-acces"}
              className="rounded border-2 border-on-primary px-6 py-3 text-center font-heading text-2xl uppercase tracking-wide hover:bg-on-primary hover:text-primary"
            >
              Organiser un tournoi
            </Link>
          </div>
        </div>
      </section>

      <section id="tournois" aria-labelledby="tournois-titre" className="mx-auto flex w-full max-w-6xl scroll-mt-4 flex-col gap-5 px-4 py-10">
        <SectionTitle id="tournois-titre" brush="à venir">
          Tournois
        </SectionTitle>
        {tournaments.length === 0 ? (
          <p className="panel p-4">Aucun tournoi annoncé pour le moment. Revenez bientôt !</p>
        ) : (
          <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {tournaments.map((t) => (
              <li key={t.slug} className="min-w-0">
                <TournamentTile tournament={t} photos={heroUrls} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section id="comment-ca-marche" aria-labelledby="comment-titre" className="mx-auto scroll-mt-4 flex w-full max-w-6xl flex-col gap-4 px-4 pb-12">
        <SectionTitle id="comment-titre" brush="marche">
          Comment ça
        </SectionTitle>
        <ol className="grid gap-4 sm:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.title} className="panel flex gap-4 p-4">
              <span
                aria-hidden="true"
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded bg-secondary font-heading text-3xl text-on-secondary"
              >
                {i + 1}
              </span>
              <span className="flex flex-col gap-1">
                <span className="font-heading text-2xl uppercase leading-tight">{s.title}</span>
                <span className="text-sm">{s.text}</span>
              </span>
            </li>
          ))}
        </ol>
        <p className="text-sm">
          Vous organisez un tournoi pour votre comité ?{" "}
          <Link href={signedIn ? "/espace" : "/demande-acces"} className="font-semibold underline underline-offset-4">
            {signedIn ? "Accéder à mon espace" : "Demander un accès organisateur"}
          </Link>
        </p>
      </section>
    </main>
  );
}

/**
 * Carte d'un tournoi de l'accueil : vignette de l'affiche sur le mur ; sans affiche, une des photos
 * d'accueil choisie de façon stable d'après le tournoi ; sans photo, le logo UFOSTREET sur le mur.
 * Image introuvable : retirée, le mur et la date restent.
 */
function TournamentTile({ tournament: t, photos }: { tournament: Upcoming; photos: string[] }) {
  const badge = dateBadge(t.starts_on);
  const posterUrl = visualPublicUrl(process.env.NEXT_PUBLIC_SUPABASE_URL, t.poster_image_path);
  const photoUrl = posterUrl ? null : fallbackPhoto(t.id, photos);
  return (
    <Link
      href={`/t/${t.slug}`}
      className="panel group flex h-full flex-col transition-transform duration-100 hover:-translate-y-0.5 focus-visible:outline-4 focus-visible:outline-offset-4 focus-visible:outline-accent motion-reduce:transition-none motion-reduce:hover:translate-none"
    >
      <span className="bg-wall relative flex h-44 items-end overflow-hidden px-4 py-3">
        {posterUrl ? (
          <StructureImage
            key={posterUrl}
            src={posterUrl}
            alt={`Affiche du tournoi ${t.name}`}
            className="absolute top-3 right-4 h-38 w-27 rotate-3 border-2 border-white object-cover"
          />
        ) : photoUrl ? (
          <>
            <StructureImage key={photoUrl} src={photoUrl} alt="" className="absolute inset-0 size-full object-cover" />
            <span aria-hidden="true" className="absolute inset-0 bg-linear-to-t from-primary/90 via-primary/30 to-transparent" />
          </>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={BRAND.ufostreet.white} alt="" className="absolute top-5 right-4 h-16 w-auto max-w-[45%] object-contain opacity-90" />
        )}
        <span className="relative flex flex-col font-heading leading-none">
          <span className="text-5xl text-secondary">{badge.day}</span>
          <span className="text-xl text-on-primary uppercase">{badge.month}</span>
        </span>
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-2 p-4">
        <StatusTag status={t.status} className="self-start" />
        <span className="font-heading text-3xl leading-none break-words group-hover:underline">{t.name}</span>
        <span className="text-sm">{publicPeriod(t.starts_on, t.ends_on)}</span>
        {t.location && <span className="text-sm text-muted">{t.location}</span>}
      </span>
    </Link>
  );
}
