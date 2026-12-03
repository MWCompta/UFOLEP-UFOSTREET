import type { Metadata } from "next";
import Link from "next/link";
import { createServerSupabase } from "@/lib/supabase/server";
import { AccessForm } from "./AccessForm";

export const metadata: Metadata = {
  title: "Accès staff",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

export default async function StaffAccessPage() {
  const supabase = await createServerSupabase();
  const { data } = await supabase.auth.getUser();
  const blocked = Boolean(data.user && !data.user.is_anonymous);

  return (
    <main className="panel mx-auto my-4 flex w-[calc(100%-1.5rem)] max-w-md flex-col gap-4 p-4 md:my-8 md:p-6">
      <h1 className="font-heading text-3xl">Accès staff</h1>
      {blocked ? (
        <>
          <p role="alert" className="rounded border border-primary bg-surface p-3 text-sm">
            Déconnectez-vous d&apos;abord pour utiliser un accès staff.
          </p>
          <Link href="/espace" className="text-primary underline">
            Retour à mon espace
          </Link>
        </>
      ) : (
        <>
          <p className="text-sm text-muted">Indiquez votre prénom pour ouvrir l&apos;écran du staff.</p>
          <AccessForm />
        </>
      )}
    </main>
  );
}
