"use client";

import { useActionState, useEffect, useState, useSyncExternalStore } from "react";
import { StaffPrivacyNote } from "@/components/legal/StaffPrivacyNote";
import { NOTICE } from "@/components/ui/Notice";
import { Button } from "@/components/ui/Button";
import { Field, TextInput } from "@/components/ui/Field";
import { parseStaffHash } from "@/lib/tournaments/staff";
import { redeemStaffToken, type RedeemState } from "./actions";

const CLEAN_URL = "/staff/acces";

type FragmentRead = { token: string | null };

/** Lecteur du fragment propre à chaque instance du formulaire : lu une fois, puis mémorisé. */
function createFragmentReader(): () => FragmentRead {
  let read: FragmentRead | undefined;
  return () => (read ??= { token: parseStaffHash(window.location.hash) });
}
/**
 * Remet l'URL nettoyée au routeur Next. Il a mémorisé au chargement l'adresse complète,
 * fragment compris (y compris dans son cache de routes : router.replace la restaurerait), et
 * la réécrit après une action sans redirection (échange refusé). Seul le replaceState que
 * le routeur intercepte (données null, sans __NA) met à jour son URL canonique.
 */
function syncRouterUrl() {
  window.history.replaceState(null, "", CLEAN_URL);
}
const subscribe = () => () => {};
// Rendu serveur et hydratation : jamais de jeton (il n'existe que dans le fragment, côté navigateur).
const serverSnapshot = () => undefined;

export function AccessForm() {
  const [readFragment] = useState(createFragmentReader);
  const read = useSyncExternalStore(subscribe, readFragment, serverSnapshot);
  const [state, action, pending] = useActionState<RedeemState, FormData>(redeemStaffToken, { error: null });

  // Le jeton est effacé de l'adresse et de l'historique dès qu'il est lu.
  useEffect(() => {
    readFragment();
    if (window.location.hash === "") return;
    // Tout de suite, en gardant l'état d'historique de Next : à l'hydratation, le routeur
    // n'intercepte pas encore replaceState (son effet s'exécute après celui-ci).
    window.history.replaceState(window.history.state, "", CLEAN_URL);
    // Puis, une fois l'interception installée, pour le routeur.
    window.setTimeout(syncRouterUrl, 0);
  }, [readFragment]);

  // Filet de sécurité après chaque réponse de l'action (échange refusé).
  useEffect(() => {
    if (window.location.hash !== "") syncRouterUrl();
  }, [state]);

  if (!read) return <p className="text-sm text-muted">Chargement…</p>;
  if (!read.token) {
    return (
      <p role="alert" className={NOTICE.alert}>
        Lien incomplet : scannez à nouveau le QR code.
      </p>
    );
  }
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="token" value={read.token} />
      <Field label="Votre prénom">
        <TextInput name="displayName" required maxLength={40} autoComplete="given-name" />
      </Field>
      {state.error && (
        <p role="alert" className={NOTICE.alert}>
          {state.error}
        </p>
      )}
      <Button size="lg" className="w-full" disabled={pending}>{pending ? "Connexion…" : "Accéder"}</Button>
      <StaffPrivacyNote />
    </form>
  );
}
