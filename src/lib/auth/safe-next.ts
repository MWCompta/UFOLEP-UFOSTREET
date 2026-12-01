/** Chemin interne sûr pour une redirection (refuse URL absolue, `//` et antislash), sinon null. */
export function safeNext(next: string | null): string | null {
  return next && next.startsWith("/") && !next.startsWith("//") && !next.includes("\\") ? next : null;
}
