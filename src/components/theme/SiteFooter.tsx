import Link from "next/link";

/** Pied de page commun : slogan « Fais vivre le ballon » et mention UFOLEP. */
export function SiteFooter() {
  const linkClass =
    "rounded px-1 underline underline-offset-4 hover:no-underline focus-visible:outline-2 focus-visible:outline-secondary";
  return (
    <footer className="bg-street-dark print:hidden mt-auto border-t-4 border-secondary text-on-primary">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-6 sm:flex-row sm:items-center sm:justify-between">
        <p className="self-start -skew-x-6 bg-secondary px-3 pt-1 font-heading text-2xl uppercase text-on-secondary">
          Fais vivre le ballon
        </p>
        <div className="flex flex-col gap-1 text-sm sm:items-end">
          <p>UFO Street League, un dispositif de l&apos;UFOLEP.</p>
          <p>
            <Link href="/" className={linkClass}>
              Accueil
            </Link>
            {" · "}
            <Link href="/demande-acces" className={linkClass}>
              Organiser un tournoi
            </Link>
          </p>
        </div>
      </div>
    </footer>
  );
}
