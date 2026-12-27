import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { signOut } from "@/app/(site)/connexion/actions";
import { AdminNavLinks } from "@/components/admin/AdminNav";
import { TourLauncher } from "@/components/tutorial/TourLauncher";
import { requireArchitect } from "@/lib/auth/session";
import { createServerSupabase } from "@/lib/supabase/server";

async function AdminShell({ children }: { children: ReactNode }) {
  await requireArchitect();
  const supabase = await createServerSupabase();
  const { count } = await supabase
    .from("access_requests")
    .select("id", { count: "exact", head: true })
    .eq("status", "pending");
  const pending = count ?? 0;

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 px-3 py-4 md:flex-row md:items-start md:gap-8 md:px-6 md:py-8">
      <aside className="bg-wall flex flex-col gap-4 border-2 border-primary p-4 text-on-primary shadow-[6px_6px_0_var(--color-secondary)] md:sticky md:top-4 md:w-64 md:shrink-0">
        <div className="flex flex-col gap-1">
          <span className="tag-tilt self-start bg-secondary px-2 pt-1 pb-0.5 font-heading text-base leading-none text-on-secondary">
            Architecte
          </span>
          <Link
            href="/espace"
            data-tour="espace-tournois"
            className="font-heading text-4xl leading-none tracking-wide focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Administration
          </Link>
        </div>
        <details className="md:hidden">
          <summary className="flex min-h-11 cursor-pointer items-center border-2 border-on-primary px-3 pt-2 pb-1 font-heading text-xl leading-none tracking-wide focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-accent">
            Menu{pending > 0 ? ` (${pending} en attente)` : ""}
          </summary>
          <nav aria-label="Administration" data-tour="admin-menu" className="mt-3">
            <AdminNavLinks pending={pending} />
          </nav>
        </details>
        <nav aria-label="Administration" data-tour="admin-menu" className="hidden md:block">
          <AdminNavLinks pending={pending} />
        </nav>
        <form action={signOut} className="border-t-2 border-on-primary/30 pt-3">
          <button
            type="submit"
            className="min-h-11 text-sm font-semibold text-on-primary underline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Se déconnecter
          </button>
        </form>
      </aside>
      <main className="flex min-w-0 flex-1 flex-col gap-6">{children}</main>
      <TourLauncher tour="administration" />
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
