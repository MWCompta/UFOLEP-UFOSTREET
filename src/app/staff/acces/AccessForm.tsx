"use client";

import { useActionState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/Button";
import { Field, TextInput } from "@/components/ui/Field";
import { parseStaffHash } from "@/lib/tournaments/staff";
import { redeemStaffToken, type RedeemState } from "./actions";

// Jeton lu une seule fois dans le fragment, puis effacé de l'URL et de l'historique.
let captured: { token: string | null } | undefined;
function readToken(): { token: string | null } {
  if (!captured) {
    captured = { token: parseStaffHash(window.location.hash) };
    window.history.replaceState(null, "", "/staff/acces");
  }
  return captured;
}
const subscribe = () => () => {};
const serverSnapshot = () => undefined;

export function AccessForm() {
  const read = useSyncExternalStore(subscribe, readToken, serverSnapshot);
  const [state, action, pending] = useActionState<RedeemState, FormData>(redeemStaffToken, { error: null });

  if (!read) return <p className="text-sm text-muted">Chargement…</p>;
  if (!read.token) {
    return (
      <p role="alert" className="rounded border border-primary bg-surface p-3 text-sm">
        Lien incomplet : scannez à nouveau le QR code.
      </p>
    );
  }
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="token" value={read.token} />
      <Field label="Votre prénom" hint="Il apparaît dans le journal des actions du tournoi.">
        <TextInput name="displayName" required maxLength={40} autoComplete="given-name" />
      </Field>
      {state.error && (
        <p role="alert" className="rounded border border-primary bg-surface p-3 text-sm">
          {state.error}
        </p>
      )}
      <Button disabled={pending}>{pending ? "Connexion…" : "Accéder"}</Button>
    </form>
  );
}
