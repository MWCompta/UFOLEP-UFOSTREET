import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { signOut } from "@/app/(site)/connexion/actions";
import { requireArchitect } from "@/lib/auth/session";
import { createServerSupabase } from "@/lib/supabase/server";

const LINKS = [
  { href: "/admin/demandes", label: "Demandes", badge: true },
  { href: "/admin/utilisateurs", label: "Utilisateurs" },
  { href: "/admin/comites", label: "Comités" },
  { href: "/admin/dispositifs", label: "Dispositifs" },
  { href: "/admin/catalogue", label: "Catalogue" },
  { href: "/admin/archivage", label: "Archivage suspendu" },
  { href: "/admin/parametres", label: "Paramètres" },
] as const;

function NavLinks({ pending }: { pending: number }) {
  return (
    <ul className="flex flex-col gap-1">
      {LINKS.map((l) => (
        <li key={l.href}>
          <Link href={l.href} className="flex items-center justify-between rounded px-3 py-2 hover:bg-surface">
            {l.label}
            {"badge" in l && pending > 0 && (
              <span
                className="rounded-full bg-primary px-2 text-xs font-semibold text-on-primary"
                aria-label={`${pending} demande(s) en attente`}
              >
                {pending}
              </span>
            )}
          </Link>
        </li>
      ))}
    </ul>
  );
}

async function AdminShell({ children }: { children: ReactNode }) {
  await requireArchitect();
  const supabase = await createServerSupabase();
  const { count } = await supabase
    .from("access_requests")
    .select("id", { count: "exact", head: true })
    .eq("status", "pending");
  const pending = count ?? 0;

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-4 p-3 md:flex-row md:items-start md:p-6">
      <aside className="panel p-4 md:w-60 md:shrink-0">
        <div className="mb-2 flex items-center justify-between">
          <Link href="/espace" className="font-heading text-lg font-semibold">
            Administration
          </Link>
        </div>
        <details className="md:hidden">
          <summary className="cursor-pointer rounded border border-primary px-3 py-2 text-sm font-semibold text-primary">
            Menu{pending > 0 ? ` (${pending} en attente)` : ""}
          </summary>
          <nav aria-label="Administration" className="mt-2">
            <NavLinks pending={pending} />
          </nav>
        </details>
        <nav aria-label="Administration" className="hidden md:block">
          <NavLinks pending={pending} />
        </nav>
        <form action={signOut} className="mt-4">
          <button type="submit" className="text-sm text-primary underline">
            Se déconnecter
          </button>
        </form>
      </aside>
      <main className="panel flex min-w-0 flex-1 flex-col gap-6 p-4 md:p-8">{children}</main>
    </div>
  );
}

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<p className="p-6">Chargement…</p>}>
      <AdminShell>{children}</AdminShell>
    </Suspense>
  );
}
