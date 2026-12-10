import Link from "next/link";
import { Wordmark } from "./Wordmark";

/** En-tête commun à tout le site : logo du dispositif, lettrage UFOSTREET et navigation. */
export function SiteHeader({ logoUrl, signedIn }: { logoUrl: string | null; signedIn: boolean }) {
  const linkClass =
    "rounded px-2 py-1 font-semibold underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-secondary";
  const ctaClass =
    "rounded bg-secondary px-3 py-1.5 font-semibold text-on-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-on-primary";
  return (
    <header className="bg-street-dark print:hidden border-b-4 border-secondary text-on-primary">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
        <Link href="/" className="flex items-center gap-3" aria-label="UFO Street League, accueil">
          {logoUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logoUrl} alt="" className="h-10 w-auto" />
          )}
          <Wordmark />
        </Link>
        <nav aria-label="Navigation principale">
          <ul className="flex flex-wrap items-center gap-1 text-sm sm:gap-3">
            <li>
              <Link href="/" className={linkClass}>
                Accueil
              </Link>
            </li>
            <li>
              <Link href="/#tournois" className={linkClass}>
                Tournois
              </Link>
            </li>
            <li>
              {signedIn ? (
                <Link href="/espace" className={ctaClass}>
                  Mon espace
                </Link>
              ) : (
                <Link href="/connexion" className={ctaClass}>
                  Se connecter
                </Link>
              )}
            </li>
          </ul>
        </nav>
      </div>
    </header>
  );
}
