"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/admin/demandes", label: "Demandes", badge: true },
  { href: "/admin/utilisateurs", label: "Utilisateurs" },
  { href: "/admin/comites", label: "Comités" },
  { href: "/admin/dispositifs", label: "Dispositifs" },
  { href: "/admin/catalogue", label: "Catalogue" },
  { href: "/admin/archivage", label: "Archivage suspendu" },
  { href: "/admin/parametres", label: "Paramètres" },
  { href: "/admin/documents", label: "Documents", tour: "admin-documents" },
  { href: "/espace/aide", label: "Aide", tour: "aide" },
] as const;

/**
 * Liens du menu d'administration (colonne noire) ; la rubrique ouverte est en jaune. `tour` :
 * attribut `data-tour` visé par le parcours « administration » du didacticiel.
 */
export function AdminNavLinks({ pending }: { pending: number }) {
  const pathname = usePathname();
  return (
    <ul className="flex flex-col gap-1.5">
      {LINKS.map((l) => {
        const active = pathname === l.href || pathname.startsWith(`${l.href}/`);
        return (
          <li key={l.href}>
            <Link
              href={l.href}
              aria-current={active ? "page" : undefined}
              data-tour={"tour" in l ? l.tour : undefined}
              className={`flex min-h-11 items-center justify-between gap-2 border-2 px-3 pt-2 pb-1 font-heading text-xl leading-none tracking-wide focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                active
                  ? "border-primary bg-secondary text-on-secondary sticker"
                  : "border-transparent text-on-primary hover:border-on-primary"
              }`}
            >
              {l.label}
              {"badge" in l && pending > 0 && (
                <span
                  className="bg-accent px-2 pt-0.5 font-body text-xs font-bold text-white"
                  aria-label={`${pending} demande(s) en attente`}
                >
                  {pending}
                </span>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
