import Link from "next/link";
import { Suspense } from "react";
import { accessRequestErrorMessage, GENERIC_ERROR } from "@/lib/access-requests/errors";
import { getSessionUser } from "@/lib/auth/session";
import { createServerSupabase } from "@/lib/supabase/server";
import { signUpForAccess, submitAccessRequest } from "./actions";

type Params = Promise<{ erreur?: string; inscription?: string; demande?: string }>;

const ERREURS_INSCRIPTION: Record<string, string> = {
  inscription_champs: "Renseignez tous les champs (mot de passe : 8 caractères minimum).",
  inscription: "Impossible de créer le compte. Vérifiez vos informations et réessayez.",
  champs: "Renseignez votre fonction (120 caractères maximum) et choisissez un comité.",
};

const STATUTS: Record<string, string> = {
  pending: "en cours d'examen",
  approved: "acceptée",
  rejected: "refusée",
};

const inputClass =
  "w-full rounded border border-muted bg-surface px-3 py-2 text-text focus:outline-2 focus:outline-primary";
const buttonClass = "w-full rounded bg-primary px-4 py-2 font-semibold text-on-primary";
const boxClass = "rounded border border-primary bg-surface p-3 text-sm";

function Alert({ erreur }: { erreur?: string }) {
  if (!erreur) return null;
  const message = Object.hasOwn(ERREURS_INSCRIPTION, erreur)
    ? ERREURS_INSCRIPTION[erreur]
    : erreur === "inconnue"
      ? GENERIC_ERROR
      : accessRequestErrorMessage(erreur);
  return (
    <p role="alert" className={boxClass}>
      {message}
    </p>
  );
}

function SignUpForm() {
  return (
    <form action={signUpForAccess} className="flex flex-col gap-3">
      <p className="text-sm text-muted">
        Créez votre compte pour demander l&apos;accès en tant que chargé·e de tournoi.
      </p>
      <label className="flex flex-col gap-1 text-sm">
        Prénom
        <input name="firstName" required autoComplete="given-name" maxLength={100} className={inputClass} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Nom
        <input name="lastName" required autoComplete="family-name" maxLength={100} className={inputClass} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Adresse e-mail
        <input name="email" type="email" required autoComplete="email" className={inputClass} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Mot de passe (8 caractères minimum)
        <input
          name="password"
          type="password"
          required
          minLength={8}
          autoComplete="new-password"
          className={inputClass}
        />
      </label>
      <button type="submit" className={buttonClass}>
        Créer mon compte
      </button>
      <p className="text-sm">
        Déjà un compte ? <Link href="/connexion" className="text-primary underline">
          Se connecter
        </Link>
      </p>
    </form>
  );
}

async function Content({ searchParams }: { searchParams: Params }) {
  const { erreur, inscription, demande } = await searchParams;
  const user = await getSessionUser();

  if (!user) {
    if (inscription === "envoyee") {
      return (
        <p role="status" className={boxClass}>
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
      <p role="status" className={boxClass}>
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
  const sorted = [...(committees ?? [])].sort((a, b) =>
    a.code.localeCompare(b.code, "fr", { numeric: true }),
  );
  const last = requests?.[0];
  const lastCommittee = (last?.committees as unknown as { name: string } | null)?.name;

  return (
    <>
      <Alert erreur={erreur} />
      {last && (
        <p role="status" className={boxClass}>
          Votre dernière demande{lastCommittee ? ` (${lastCommittee})` : ""} est{" "}
          {STATUTS[last.status] ?? last.status}.
        </p>
      )}
      {last?.status !== "pending" && (
        <form action={submitAccessRequest} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm">
            Comité
            <select name="committeeId" required defaultValue="" className={inputClass}>
              <option value="" disabled>
                Choisir un comité
              </option>
              {sorted.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} – {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Fonction
            <input name="functionTitle" required maxLength={120} className={inputClass} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Message (facultatif)
            <textarea name="message" rows={4} maxLength={2000} className={inputClass} />
          </label>
          <button type="submit" className={buttonClass}>
            Envoyer la demande
          </button>
        </form>
      )}
    </>
  );
}

export default function DemandeAccesPage({ searchParams }: { searchParams: Params }) {
  return (
    <main className="panel mx-auto my-6 flex w-[calc(100%-1.5rem)] max-w-md flex-col gap-6 p-6 sm:my-12">
      <h1 className="font-heading text-3xl">Demande d&apos;accès</h1>
      <Suspense>
        <Content searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
