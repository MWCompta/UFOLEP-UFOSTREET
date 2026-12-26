import type { Metadata } from "next";
import Link from "next/link";
import { NOTICE } from "@/components/espace/TournamentFlash";
import { buttonClass } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { PageHero } from "@/components/ui/PageHero";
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
    <main className="flex flex-1 flex-col">
      <PageHero eyebrow="Staff" title="Accès staff" />
      <div className="mx-auto flex w-full max-w-md flex-col gap-5 px-3 pt-6 pb-14 sm:px-4">
        {blocked ? (
          <>
            <p role="alert" className={NOTICE.alert}>
              Déconnectez-vous d&apos;abord pour utiliser un accès staff.
            </p>
            <Link href="/espace" className={`${buttonClass("neutral")} self-start`}>
              Retour à mon espace
            </Link>
          </>
        ) : (
          <Card className="flex flex-col gap-4">
            <p className="text-sm">Indiquez votre prénom pour ouvrir l&apos;écran du staff.</p>
            <AccessForm />
          </Card>
        )}
      </div>
    </main>
  );
}
