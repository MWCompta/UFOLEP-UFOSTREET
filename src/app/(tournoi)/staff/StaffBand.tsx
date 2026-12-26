import Link from "next/link";
import type { ReactNode } from "react";

/**
 * Haut compact des écrans de travail du staff (saisie, table de marque) : bande noire texturée,
 * lien retour, titre Bebas et nom du tournoi ; reste court pour laisser la place à la saisie sur téléphone.
 */
export function StaffBand({
  back,
  title,
  children,
}: {
  back: { href: string; label: string };
  title: string;
  children?: ReactNode;
}) {
  return (
    <section className="bg-wall border-b-[6px] border-secondary text-on-primary">
      <div className="mx-auto flex w-full max-w-6xl min-w-0 flex-col gap-1 px-3 pt-2 pb-4 sm:px-4 sm:pt-4">
        <Link
          href={back.href}
          className="inline-flex min-h-11 items-center gap-1 self-start text-sm font-semibold text-on-primary underline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <span aria-hidden="true">←</span> {back.label}
        </Link>
        <h1 className="font-heading text-4xl leading-none font-normal sm:text-5xl">{title}</h1>
        {children}
      </div>
    </section>
  );
}

/** Choix du tournoi (session staff ouvrant plusieurs tournois), en pastilles sur la bande noire. */
export function TournamentSwitch({
  tournaments,
  current,
  href,
}: {
  tournaments: [string, string][];
  current: string;
  href: (id: string) => string;
}) {
  if (tournaments.length <= 1) return null;
  return (
    <nav aria-label="Tournois" className="flex flex-wrap gap-2">
      {tournaments.map(([id, name]) => (
        <Link
          key={id}
          href={href(id)}
          aria-current={id === current ? "page" : undefined}
          className={`flex min-h-11 items-center border-2 px-3 pt-1.5 pb-1 font-heading text-lg leading-none focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-accent ${
            id === current ? "border-secondary bg-secondary text-on-secondary" : "border-on-primary text-on-primary"
          }`}
        >
          {name}
        </Link>
      ))}
    </nav>
  );
}
