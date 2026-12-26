import Link from "next/link";
import { SiteChrome } from "@/components/theme/SiteChrome";
import { buttonClass } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHero } from "@/components/ui/PageHero";
import { isSignedIn } from "@/lib/auth/session";

/** Page introuvable : rendue sous la mise en page racine seule, elle porte donc l'habillage commun. */
export default async function NotFound() {
  return (
    <SiteChrome signedIn={await isSignedIn()}>
      <main className="flex flex-1 flex-col">
        <PageHero eyebrow="Erreur 404" title="Page introuvable" />
        <div className="mx-auto w-full max-w-xl px-4 pt-8 pb-14">
          <EmptyState
            title="Hors du terrain"
            text="La page que vous cherchez n'existe pas ou n'est pas accessible."
            action={
              <Link href="/" className={buttonClass("primary")}>
                Retour à l&apos;accueil
              </Link>
            }
          />
        </div>
      </main>
    </SiteChrome>
  );
}
