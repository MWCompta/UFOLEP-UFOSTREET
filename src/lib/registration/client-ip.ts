const DEV_FALLBACK_SALT = "ufolep-registration-rate-limit-dev";

/**
 * Empreinte SHA-256 (hex) de l'adresse IP du client, salée. Sert uniquement à la
 * limitation de débit : l'adresse brute n'est ni stockée ni journalisée.
 * En production : cf-connecting-ip uniquement (posé par Cloudflare, non falsifiable)
 * et RATE_LIMIT_SALT obligatoire (erreur sinon). Hors production : x-forwarded-for
 * accepté et sel de repli.
 */
export async function clientIpHash(headers: Headers, salt: string | undefined): Promise<string> {
  const production = process.env.NODE_ENV === "production";
  if (production && !salt) throw new Error("RATE_LIMIT_SALT est manquant");
  const cf = headers.get("cf-connecting-ip")?.trim();
  const forwarded = production ? undefined : headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = cf || forwarded || "unknown";
  const data = new TextEncoder().encode(`${salt || DEV_FALLBACK_SALT}:${ip}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
