import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { HelpBrowser } from "@/components/aide/HelpBrowser";
import { ReplayTours } from "@/components/tutorial/ReplayTours";
import { PageHero } from "@/components/ui/PageHero";
import { HELP_SECTIONS } from "@/content/aide/sections";
import { getSessionUser } from "@/lib/auth/session";
import { hasManagerRole } from "@/lib/auth/session-model";

export const metadata: Metadata = { title: "Aide" };

/**
 * Page Aide (spec module 9 § 7) : toute personne ayant un rôle (architecte, responsable de comité,
 * chargé·e de tournoi) ; sans rôle (demande en attente ou refusée), retour à Mon espace.
 */
async function HelpContent() {
  const user = await getSessionUser();
  if (!user) redirect("/connexion");
  if (!hasManagerRole(user)) redirect("/espace");
  return (
    <>
      <PageHero eyebrow="Mon espace" title="Aide">
        <p>
          Les questions fréquentes, classées comme les onglets d&apos;un tournoi : retrouvez la section de l&apos;onglet
          où vous êtes, ses points bloquants et les réponses aux problèmes les plus courants.
        </p>
      </PageHero>
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-9 px-4 pt-8 pb-14">
        <HelpBrowser sections={HELP_SECTIONS} />
        <div id="revoir-visites">
          <ReplayTours user={user} />
        </div>
      </div>
    </>
  );
}

export default function HelpPage() {
  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <Suspense fallback={<p className="mx-auto w-full max-w-6xl px-4 py-8">Chargement…</p>}>
        <HelpContent />
      </Suspense>
    </main>
  );
}
