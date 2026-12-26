import Link from "next/link";
import { FinalsLink } from "@/components/finals/FinalsLink";

export type TournamentSection = "tournoi" | "planning" | "classement" | "finale" | "statistiques";

const LINK =
  "flex min-h-11 items-center px-4 pt-3 pb-2 font-heading text-[22px] leading-none tracking-wide focus-visible:outline-4 focus-visible:-outline-offset-4 focus-visible:outline-accent";
const linkClass = (active: boolean) =>
  `${LINK} ${active ? "bg-primary text-secondary" : "text-on-secondary hover:bg-primary/10"}`;

/**
 * Rubriques d'un tournoi sur une bande jaune (rubrique courante en bloc noir, `aria-current="page"`).
 * Planning, Classement, Statistiques (et Phase finale dès qu'une catégorie est qualifiée) seulement une fois
 * le planning publié ; Plan du site s'il existe un plan (section de la page Planning). Écran étroit : la
 * bande défile seule, la page ne déborde pas.
 */
export function TournamentNav({
  slug,
  current,
  published,
  hasPlan = false,
}: {
  slug: string;
  current: TournamentSection | null;
  published: boolean;
  hasPlan?: boolean;
}) {
  const base = `/t/${slug}`;
  const item = (section: TournamentSection, href: string, label: string) => (
    <li key={section}>
      <Link href={href} aria-current={current === section ? "page" : undefined} className={linkClass(current === section)}>
        {label}
      </Link>
    </li>
  );
  return (
    <nav aria-label="Rubriques du tournoi" className="border-b-[3px] border-primary bg-secondary print:hidden">
      <ul className="mx-auto flex w-full max-w-6xl gap-1 overflow-x-auto px-4 whitespace-nowrap">
        {item("tournoi", base, "Le tournoi")}
        {published && (
          <>
            {item("planning", `${base}/planning`, "Planning")}
            {item("classement", `${base}/classement`, "Classement")}
            {current === "finale" ? (
              item("finale", `${base}/finale`, "Phase finale")
            ) : (
              <FinalsLink slug={slug} className={linkClass(false)} listItem />
            )}
            {item("statistiques", `${base}/statistiques`, "Statistiques")}
            {hasPlan && (
              <li>
                <Link href={`${base}/planning#plan`} className={linkClass(false)}>
                  Plan du site
                </Link>
              </li>
            )}
          </>
        )}
      </ul>
    </nav>
  );
}
