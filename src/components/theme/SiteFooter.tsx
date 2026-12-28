import Link from "next/link";
import type { ThemeContact } from "@/domain/theme/tokens";
import { BRAND, BRAND_ALT } from "@/lib/brand/assets";

const linkClass =
  "self-start underline-offset-4 hover:text-secondary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-secondary";
const titleClass = "font-heading text-2xl tracking-wide text-secondary";

const isUrl = (v: string) => /^https?:\/\//i.test(v);

/** Lien d'un réseau social : adresse saisie telle quelle, ou construite depuis le nom du compte. */
function social(value: string, network: "Instagram" | "Facebook"): { href: string; label: string } {
  if (isUrl(value)) return { href: value, label: network };
  const handle = value.replace(/^@/, "");
  return network === "Instagram"
    ? { href: `https://www.instagram.com/${encodeURIComponent(handle)}/`, label: `Instagram @${handle}` }
    : { href: `https://www.facebook.com/${encodeURIComponent(handle)}`, label: `Facebook ${handle}` };
}

function ContactColumn({ contact }: { contact: ThemeContact }) {
  const name = contact.name?.trim();
  const phone = contact.phone?.trim();
  const instagram = contact.instagram?.trim();
  const facebook = contact.facebook?.trim();
  if (!name && !phone && !instagram && !facebook) return null;
  return (
    <div className="flex flex-col gap-2 text-sm">
      <h2 className={titleClass}>Contact</h2>
      {name && <p>{name}</p>}
      {phone && (
        <a href={`tel:${phone.replace(/[^\d+]/g, "")}`} className={linkClass}>
          {phone}
        </a>
      )}
      {[instagram && social(instagram, "Instagram"), facebook && social(facebook, "Facebook")]
        .filter((l) => !!l)
        .map((l) => (
          <a key={l.label} href={l.href} className={linkClass} rel="noopener noreferrer" target="_blank">
            {l.label}
          </a>
        ))}
    </div>
  );
}

/**
 * Bas de page commun : présentation du dispositif, liens, contact (s'il est renseigné dans le thème),
 * puis une ligne avec les logos UFOLEP blancs aux coins et la mention centrée. Masqué à l'impression.
 */
export function SiteFooter({ contact, signedIn }: { contact: ThemeContact | null; signedIn: boolean }) {
  const year = new Date().getFullYear();
  return (
    <footer className="bg-wall mt-auto border-t-[6px] border-secondary text-on-primary print:hidden">
      <div className="mx-auto grid w-full max-w-6xl gap-8 px-4 pt-10 pb-7 sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex flex-col gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={BRAND.league.white} alt="UFOSTREET League" className="h-12 w-auto self-start" />
          <p className="tag-tilt self-start bg-secondary px-3 pt-1 font-heading text-2xl text-on-secondary shadow-[4px_4px_0_var(--color-accent)]">
            Fais vivre le ballon
          </p>
          <p className="text-sm leading-relaxed">
            Tournois de foot de rue, défis et cultures urbaines, au cœur des quartiers et des villages.
          </p>
        </div>
        <nav aria-label="Le dispositif" className="flex flex-col gap-2 text-sm">
          <h2 className={titleClass}>Le dispositif</h2>
          <Link href="/#tournois" className={linkClass}>
            Tous les tournois
          </Link>
          <Link href="/#comment-ca-marche" className={linkClass}>
            Comment ça marche
          </Link>
          <Link href="/demande-acces" className={linkClass}>
            Organiser un tournoi
          </Link>
          {signedIn ? (
            <Link href="/espace" className={linkClass}>
              Mon espace
            </Link>
          ) : (
            <Link href="/connexion" className={linkClass}>
              Se connecter
            </Link>
          )}
        </nav>
        <nav aria-label="Informations" className="flex flex-col gap-2 text-sm">
          <h2 className={titleClass}>Informations</h2>
          <Link href="/mentions-legales" className={linkClass}>
            Mentions légales
          </Link>
          <Link href="/donnees-personnelles" className={linkClass}>
            Données personnelles
          </Link>
        </nav>
        {contact && <ContactColumn contact={contact} />}
      </div>
      <div className="border-t border-white/20">
        <div className="mx-auto grid w-full max-w-6xl grid-cols-2 items-center gap-x-4 gap-y-3 px-4 py-4 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={BRAND.ufolep.white} alt={BRAND_ALT.ufolep} className="h-7 w-auto max-w-full justify-self-start object-contain md:h-9" />
          <p className="col-span-2 row-start-2 text-center text-sm sm:col-span-1 sm:col-start-2 sm:row-start-1">
            UFOSTREET League, un dispositif de l&apos;UFOLEP · © {year}
          </p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={BRAND.ufolep54.white}
            alt={BRAND_ALT.ufolep54}
            className="h-9 w-auto max-w-full justify-self-end object-contain sm:col-start-3 sm:row-start-1 md:h-[46px]"
          />
        </div>
      </div>
    </footer>
  );
}
