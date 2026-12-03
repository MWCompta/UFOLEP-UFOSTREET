import { redirect } from "next/navigation";
import { Suspense } from "react";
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

const inputClass =
  "w-full rounded border border-muted bg-surface px-3 py-2 text-text focus:outline-2 focus:outline-primary";
const buttonClass = "w-full rounded bg-primary px-4 py-2 font-semibold text-on-primary";

async function Messages({ searchParams }: { searchParams: Promise<{ erreur?: string; lien?: string }> }) {
  const { erreur, lien } = await searchParams;
  const message = erreur ? ERREURS[erreur] : undefined;
  return (
    <>
      {message && (
        <p role="alert" className="rounded border border-primary bg-surface p-3 text-sm">
          {message}
        </p>
      )}
      {lien === "envoye" && (
        <p role="status" className="rounded border border-primary bg-surface p-3 text-sm">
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

export default function ConnexionPage({
  searchParams,
}: {
  searchParams: Promise<{ erreur?: string; lien?: string }>;
}) {
  return (
    <main className="panel mx-auto my-6 flex w-[calc(100%-1.5rem)] max-w-md flex-col gap-6 p-6 sm:my-12">
      <h1 className="font-heading text-3xl">Connexion</h1>
      <Suspense>
        <RedirectIfSignedIn />
        <Messages searchParams={searchParams} />
      </Suspense>

      <form action={signInWithPassword} className="flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-sm">
          Adresse e-mail
          <input name="email" type="email" required autoComplete="email" className={inputClass} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Mot de passe
          <input
            name="password"
            type="password"
            required
            autoComplete="current-password"
            className={inputClass}
          />
        </label>
        <button type="submit" className={buttonClass}>
          Se connecter
        </button>
      </form>

      <hr className="border-muted" />

      <form action={sendMagicLink} className="flex flex-col gap-3">
        <h2 className="font-heading text-xl">Sans mot de passe</h2>
        <label className="flex flex-col gap-1 text-sm">
          Adresse e-mail
          <input name="email" type="email" required autoComplete="email" className={inputClass} />
        </label>
        <button type="submit" className="w-full rounded border border-primary px-4 py-2 font-semibold text-primary">
          Recevoir un lien de connexion
        </button>
      </form>
    </main>
  );
}
