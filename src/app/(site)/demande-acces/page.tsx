import Link from "next/link";
import { Suspense } from "react";
import { PrivacyLink } from "@/components/legal/PrivacyLink";
import { NOTICE } from "@/components/ui/Notice";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Field, Select, TextArea, TextInput } from "@/components/ui/Field";
import { PageHero } from "@/components/ui/PageHero";
import { accessRequestErrorMessage, GENERIC_ERROR } from "@/lib/access-requests/errors";
import { getSessionUser } from "@/lib/auth/session";
import { createServerSupabase } from "@/lib/supabase/server";
import { signUpForAccess, submitAccessRequest } from "./actions";

type Params = Promise<{ erreur?: string; inscription?: string; demande?: string }>;

const ERREURS_INSCRIPTION: Record<string, string> = {
  inscription_champs: "Renseignez tous les champs (mot de passe : 8 caractères minimum).",
  champs: "Renseignez votre fonction (120 caractères maximum) et choisissez un comité.",
};

const STATUTS: Record<string, string> = {
  pending: "en cours d'examen",
  approved: "acceptée",
  rejected: "refusée",
};

function Alert({ erreur }: { erreur?: string }) {
  if (!erreur) return null;
  const message = Object.hasOwn(ERREURS_INSCRIPTION, erreur)
    ? ERREURS_INSCRIPTION[erreur]
    : erreur === "inconnue"
      ? GENERIC_ERROR
      : accessRequestErrorMessage(erreur);
  return (
    <p role="alert" className={NOTICE.alert}>
      {message}
    </p>
  );
}

function SignUpForm() {
  return (
    <Card>
      <form action={signUpForAccess} className="flex flex-col gap-4">
        <p className="text-sm">Créez votre compte pour demander l&apos;accès en tant que chargé·e de tournoi.</p>
        <Field label="Prénom">
          <TextInput name="firstName" required autoComplete="given-name" maxLength={100} />
        </Field>
        <Field label="Nom">
          <TextInput name="lastName" required autoComplete="family-name" maxLength={100} />
        </Field>
        <Field label="Adresse e-mail">
          <TextInput name="email" type="email" required autoComplete="email" />
        </Field>
        <Field label="Mot de passe (8 caractères minimum)">
          <TextInput name="password" type="password" required minLength={8} autoComplete="new-password" />
        </Field>
        <Button size="lg" className="w-full">
          Créer mon compte
        </Button>
        <p className="text-sm">
          Déjà un compte ?{" "}
          <Link href="/connexion" className="font-semibold underline">
            Se connecter
          </Link>
        </p>
      </form>
    </Card>
  );
}

async function Content({ searchParams }: { searchParams: Params }) {
  const { erreur, inscription, demande } = await searchParams;
  const user = await getSessionUser();

  if (!user) {
    if (inscription === "envoyee") {
      return (
        <p role="status" className={NOTICE.ok}>
          Vérifiez votre boîte mail pour confirmer votre adresse.
        </p>
      );
    }
    return (
      <>
        <Alert erreur={erreur} />
        <SignUpForm />
      </>
    );
  }

  if (demande === "envoyee") {
    return (
      <p role="status" className={NOTICE.ok}>
        Votre demande a bien été envoyée. Vous recevrez une réponse par e-mail.
      </p>
    );
  }

  const supabase = await createServerSupabase();
  const [{ data: committees }, { data: requests }] = await Promise.all([
    supabase.from("committees").select("id, code, name").eq("is_active", true),
    supabase
      .from("access_requests")
      .select("status, created_at, committees(name)")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(1),
  ]);
  const sorted = [...(committees ?? [])].sort((a, b) => a.code.localeCompare(b.code, "fr", { numeric: true }));
  const last = requests?.[0];
  const lastCommittee = (last?.committees as unknown as { name: string } | null)?.name;

  return (
    <>
      <Alert erreur={erreur} />
      {last && (
        <p role="status" className={NOTICE.info}>
          Votre dernière demande{lastCommittee ? ` (${lastCommittee})` : ""} est {STATUTS[last.status] ?? last.status}.
        </p>
      )}
      {last?.status !== "pending" && (
        <Card>
          <form action={submitAccessRequest} className="flex flex-col gap-4">
            <Field label="Comité">
              <Select name="committeeId" required defaultValue="">
                <option value="" disabled>
                  Choisir un comité
                </option>
                {sorted.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} – {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Fonction">
              <TextInput name="functionTitle" required maxLength={120} />
            </Field>
            <Field label="Message (facultatif)">
              <TextArea name="message" rows={4} maxLength={2000} />
            </Field>
            <Button size="lg" className="w-full">
              Envoyer la demande
            </Button>
          </form>
        </Card>
      )}
    </>
  );
}

export default function DemandeAccesPage({ searchParams }: { searchParams: Params }) {
  return (
    <main className="flex flex-1 flex-col">
      <PageHero eyebrow="Espace organisateur" title="Demande d'accès">
        <p>Vous organisez des tournois UFOSTREET ? Demandez votre accès de chargé·e de tournoi à votre comité.</p>
      </PageHero>
      <div className="mx-auto flex w-full max-w-md flex-col gap-5 px-4 pt-8 pb-14">
        <Suspense>
          <Content searchParams={searchParams} />
        </Suspense>
        <p className="text-xs text-muted">
          Pour savoir ce que deviennent vos informations, voir la page <PrivacyLink />.
        </p>
      </div>
    </main>
  );
}
