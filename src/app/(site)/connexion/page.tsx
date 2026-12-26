import { redirect } from "next/navigation";
import { Suspense } from "react";
import { NOTICE } from "@/components/espace/TournamentFlash";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Field, TextInput } from "@/components/ui/Field";
import { PageHero } from "@/components/ui/PageHero";
import { getSessionUser } from "@/lib/auth/session";
import { homePathFor } from "@/lib/auth/session-model";
import { sendMagicLink, signInWithPassword } from "./actions";

const ERREURS: Record<string, string> = {
  champs: "Veuillez renseigner tous les champs.",
  identifiants: "E-mail ou mot de passe incorrect.",
  envoi: "Impossible d'envoyer le lien de connexion. Réessayez dans quelques instants.",
  callback:
    "Ce lien de connexion n'est plus valable : il a peut-être expiré ou déjà été utilisé. Demandez-en un nouveau ci-dessous.",
  lien: "Ce lien n'est plus valable : il a peut-être expiré ou déjà été utilisé. Demandez-en un nouveau ci-dessous.",
};

async function Messages({ searchParams }: { searchParams: Promise<{ erreur?: string; lien?: string }> }) {
  const { erreur, lien } = await searchParams;
  const message = erreur ? ERREURS[erreur] : undefined;
  return (
    <>
      {message && (
        <p role="alert" className={NOTICE.alert}>
          {message}
        </p>
      )}
      {lien === "envoye" && (
        <p role="status" className={NOTICE.ok}>
          Lien envoyé : consultez votre boîte mail pour vous connecter.
        </p>
      )}
    </>
  );
}

async function RedirectIfSignedIn() {
  const user = await getSessionUser();
  if (user) redirect(homePathFor(user));
  return null;
}

export default function ConnexionPage({ searchParams }: { searchParams: Promise<{ erreur?: string; lien?: string }> }) {
  return (
    <main className="flex flex-1 flex-col">
      <PageHero eyebrow="Espace organisateur" title="Connexion">
        <p>Chargé·es de tournoi, responsables de comité et architectes : connectez-vous pour accéder à votre espace.</p>
      </PageHero>
      <div className="mx-auto flex w-full max-w-md flex-col gap-5 px-4 pt-8 pb-14">
        <Suspense>
          <RedirectIfSignedIn />
          <Messages searchParams={searchParams} />
        </Suspense>

        <Card className="flex flex-col gap-6">
          <form action={signInWithPassword} className="flex flex-col gap-4">
            <Field label="Adresse e-mail">
              <TextInput name="email" type="email" required autoComplete="email" />
            </Field>
            <Field label="Mot de passe">
              <TextInput name="password" type="password" required autoComplete="current-password" />
            </Field>
            <Button size="lg" className="w-full">
              Se connecter
            </Button>
          </form>

          <hr className="border-t-2 border-dashed border-primary/30" />

          <form action={sendMagicLink} className="flex flex-col gap-4">
            <h2 className="font-heading text-3xl leading-none font-normal">Sans mot de passe</h2>
            <Field label="Adresse e-mail">
              <TextInput name="email" type="email" required autoComplete="email" />
            </Field>
            <Button variant="neutral" className="w-full">
              Recevoir un lien de connexion
            </Button>
          </form>
        </Card>
      </div>
    </main>
  );
}
