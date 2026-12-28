/** Saisie (score, période) non envoyée : les valeurs restent à l'écran. */
export const NETWORK_MESSAGE = "Pas de réseau : votre saisie est gardée. Réessayez dès que le réseau revient.";
/** Action sans saisie (chrono, forfait, qualification, écran…) non envoyée. */
export const NETWORK_ACTION_MESSAGE =
  "Pas de réseau : l'action n'a pas été envoyée. Réessayez dès que le réseau revient.";

/** Envoi refusé par le site (version du site changée depuis l'ouverture de la page). */
export const UPDATE_MESSAGE = "Le site a été mis à jour : notez votre saisie, puis rechargez la page.";

export type NetworkFailure = { ok: false; code: "NETWORK"; message: string };
export type UpdateFailure = { ok: false; code: "UPDATE"; message: string };

/**
 * Appelle une action serveur depuis un composant client. Si l'envoi échoue (réseau coupé : TypeError
 * du navigateur) ou ne répond pas dans le délai (`timeoutMs`, 15 s par défaut), renvoie un refus
 * `NETWORK` (message `message`, NETWORK_MESSAGE par défaut) au lieu de lever une erreur : la page
 * reste affichée avec ce qui a été saisi, et un nouvel essai est possible. Toute autre erreur sans
 * `digest` (action inconnue du site après une mise à jour, réponse inattendue) renvoie `UPDATE`
 * (UPDATE_MESSAGE) : la saisie reste à l'écran, un rechargement est nécessaire. Les réponses de l'action, refus compris, sont
 * renvoyées telles quelles. Une action qui dépasse le délai peut tout de même aboutir côté serveur :
 * l'appelant doit le prévoir au nouvel essai.
 */
export async function callAction<T>(
  run: () => Promise<T>,
  opts: { timeoutMs?: number; message?: string } = {},
): Promise<T | NetworkFailure | UpdateFailure> {
  const failure: NetworkFailure = { ok: false, code: "NETWORK", message: opts.message ?? NETWORK_MESSAGE };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<NetworkFailure>((resolve) => {
    timer = setTimeout(() => resolve(failure), opts.timeoutMs ?? 15_000);
  });
  try {
    return await Promise.race([run(), timeout]);
  } catch (error) {
    // Erreurs venues du serveur ou du routeur (redirection, erreur levée par l'action) : elles
    // portent un `digest` et gardent leur traitement habituel.
    if (typeof error === "object" && error !== null && typeof (error as { digest?: unknown }).digest === "string") {
      throw error;
    }
    if (error instanceof TypeError) return failure;
    return { ok: false, code: "UPDATE", message: UPDATE_MESSAGE };
  } finally {
    clearTimeout(timer);
  }
}
