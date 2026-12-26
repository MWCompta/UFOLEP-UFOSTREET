import Link from "next/link";
import { BRAND } from "@/lib/brand/assets";

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-secondary";

/** En-tête commun : logo UFOSTREET League (vers l'accueil) et navigation en lettrage Bebas. */
export function SiteHeader({ signedIn }: { signedIn: boolean }) {
  const linkClass = `px-1 py-2 underline-offset-4 hover:text-secondary hover:underline ${focus}`;
  const ctaClass = `inline-flex min-h-11 items-center bg-secondary px-4 pt-1 text-on-secondary shadow-[3px_3px_0_var(--color-accent)] ${focus}`;
  return (
    <header className="bg-wall border-t-4 border-secondary text-on-primary print:hidden">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
        <Link href="/" className={`shrink-0 ${focus}`} aria-label="UFOSTREET League, accueil">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={BRAND.league.white} alt="" className="h-8 w-auto md:h-10" />
        </Link>
        <nav aria-label="Navigation principale">
          <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 font-heading text-xl tracking-wide sm:gap-x-6">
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
