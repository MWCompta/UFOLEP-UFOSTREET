import Link from "next/link";
import { SiteChrome } from "@/components/theme/SiteChrome";
import { buttonClass } from "@/components/ui/Button";
import { isSignedIn } from "@/lib/auth/session";

/** Page introuvable : rendue sous la mise en page racine seule, elle porte donc l'habillage commun. */
export default async function NotFound() {
  return (
    <SiteChrome signedIn={await isSignedIn()}>
      <main className="panel mx-auto my-10 flex w-[calc(100%-1.5rem)] max-w-xl flex-col items-center gap-6 p-8 text-center">
        <h1 className="font-heading text-3xl">Page introuvable</h1>
        <p className="text-muted">La page que vous cherchez n&apos;existe pas ou n&apos;est pas accessible.</p>
        <Link href="/" className={buttonClass("primary")}>
          Retour à l&apos;accueil
        </Link>
      </main>
    </SiteChrome>
  );
}
