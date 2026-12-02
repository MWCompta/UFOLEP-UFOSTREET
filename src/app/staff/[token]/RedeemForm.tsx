"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/Button";
import { Field, TextInput } from "@/components/ui/Field";
import { redeemStaffToken, type RedeemState } from "./actions";

export function RedeemForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState<RedeemState, FormData>(redeemStaffToken.bind(null, token), {
    error: null,
  });
  return (
    <form action={action} className="flex flex-col gap-3">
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
