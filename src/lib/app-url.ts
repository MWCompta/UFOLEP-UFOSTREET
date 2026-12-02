/** Base URL de l'application, uniquement depuis APP_URL (jamais depuis les en-têtes de requête). */
export function appBaseUrl(env: { APP_URL?: string; NODE_ENV?: string }): string | null {
  const configured = env.APP_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  return env.NODE_ENV === "production" ? null : "http://localhost:3000";
}
