export const NETWORK_MESSAGE = "Pas de réseau : votre saisie est gardée. Réessayez dès que le réseau revient.";

export type NetworkFailure = { ok: false; code: "NETWORK"; message: string };

const NETWORK_FAILURE: NetworkFailure = { ok: false, code: "NETWORK", message: NETWORK_MESSAGE };

/**
 * Appelle une action serveur depuis un composant client. Si l'envoi échoue (réseau coupé) ou ne
 * répond pas dans le délai (`timeoutMs`, 15 s par défaut), renvoie un refus `NETWORK` au lieu de
 * lever une erreur : la page reste affichée avec ce qui a été saisi, et un nouvel essai est possible.
 * Les réponses de l'action, refus compris, sont renvoyées telles quelles. Une action qui dépasse le
 * délai peut tout de même aboutir côté serveur : l'appelant doit le prévoir au nouvel essai.
 */
export async function callAction<T>(
  run: () => Promise<T>,
  opts: { timeoutMs?: number } = {},
): Promise<T | NetworkFailure> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<NetworkFailure>((resolve) => {
    timer = setTimeout(() => resolve(NETWORK_FAILURE), opts.timeoutMs ?? 15_000);
  });
  try {
    return await Promise.race([run(), timeout]);
  } catch (error) {
    // Erreurs venues du serveur ou du routeur (redirection, erreur levée par l'action) : elles
    // portent un `digest` et gardent leur traitement habituel.
    if (typeof error === "object" && error !== null && typeof (error as { digest?: unknown }).digest === "string") {
      throw error;
    }
    return NETWORK_FAILURE;
  } finally {
    clearTimeout(timer);
  }
}
