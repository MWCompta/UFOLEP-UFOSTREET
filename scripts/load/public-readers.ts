/**
 * Test de charge des lectures publiques, contre la base LOCALE uniquement (`supabase start`).
 *
 * Simule N téléphones du public restés sur la page Classement d'un tournoi en cours : chacun fait
 * les mêmes lectures que le navigateur, avec la clé anonyme (voir READER_FEEDS), pendant M minutes.
 * Mesure le nombre de requêtes, les octets reçus (et leur taille une fois compressés en gzip, telle
 * qu'un navigateur la recevrait d'un serveur qui compresse), les temps de réponse et les erreurs.
 *
 * Usage (après `source` du fichier d'environnement local, qui fournit NEXT_PUBLIC_SUPABASE_ANON_KEY) :
 *   pnpm exec tsx scripts/load/public-readers.ts --url http://127.0.0.1:54321 --slug <slug> \
 *     [--lecteurs 300] [--minutes 5] [--intervalle 10]
 *
 * Toute adresse autre que 127.0.0.1, localhost ou ::1 est refusée : jamais le site en ligne.
 * Compte rendu des mesures : docs/test-de-charge.md.
 */
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

/**
 * Lectures d'un téléphone sur la page Classement, relevées dans le code des pages publiques :
 * `PageViewPing` (une fois), `LiveProvider` → `useLiveFeed`, `LiveStandings` → `useLiveResults` et
 * `useFinals` (intervalle public, 10 s par défaut), `useGamification` (planning publié et
 * gamification ensemble, toutes les 60 s, `GAMIFICATION_INTERVAL_MS`), et le lien « Phase finale » de
 * la barre du tournoi (`FinalsLink`, deuxième lecture de `public_finals` toutes les 60 s).
 */
export const READER_FEEDS: { rpc: string; every: "once" | "interval" | number }[] = [
  { rpc: "record_page_view", every: "once" },
  { rpc: "public_live", every: "interval" },
  { rpc: "public_results", every: "interval" },
  { rpc: "public_finals", every: "interval" },
  { rpc: "public_schedule", every: 60_000 },
  { rpc: "public_gamification", every: 60_000 },
  { rpc: "public_finals", every: 60_000 },
];

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);
const REFUSED =
  "Adresse refusée : le test de charge ne vise que la base locale (http://127.0.0.1, http://localhost ou http://[::1]). Jamais le site en ligne.";

/** Adresse Supabase locale, sinon erreur (message en français). */
export function assertLocalUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(REFUSED);
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || !LOCAL_HOSTS.has(url.hostname))
    throw new Error(REFUSED);
  return url;
}

export type Options = { url: string; slug: string; readers: number; minutes: number; intervalSeconds: number };

function positive(name: string, value: string | undefined): number {
  const n = Number(value);
  if (value === undefined || !Number.isFinite(n) || n <= 0) throw new Error(`${name} attend un nombre positif.`);
  return n;
}

export function parseArgs(argv: string[]): Options {
  const args = new Map<string, string>();
  for (let i = 0; i < argv.length; i += 2) {
    if (!argv[i].startsWith("--")) throw new Error(`Argument inattendu : ${argv[i]}`);
    args.set(argv[i], argv[i + 1]);
  }
  const url = args.get("--url");
  if (!url) throw new Error("--url est obligatoire (adresse de la base Supabase locale).");
  assertLocalUrl(url);
  const slug = args.get("--slug");
  if (!slug) throw new Error("--slug est obligatoire (adresse courte du tournoi).");
  const num = (name: string, fallback: number) => (args.has(name) ? positive(name, args.get(name)) : fallback);
  return {
    url,
    slug,
    readers: Math.round(num("--lecteurs", 300)),
    minutes: num("--minutes", 5),
    intervalSeconds: num("--intervalle", 10),
  };
}

/** Centile au rang le plus proche, sur des valeurs déjà triées (0 si aucune). */
export function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[Math.min(rank, sorted.length) - 1];
}

export type Sample = { rpc: string; ms: number; bytes: number; ok: boolean; gzipBytes?: number };
type Stats = { requests: number; errors: number; bytes: number; gzipBytes: number; medianMs: number; p95Ms: number };

function stats(samples: Sample[]): Stats {
  const ms = samples.map((s) => s.ms).sort((a, b) => a - b);
  return {
    requests: samples.length,
    errors: samples.filter((s) => !s.ok).length,
    bytes: samples.reduce((a, s) => a + s.bytes, 0),
    gzipBytes: samples.reduce((a, s) => a + (s.gzipBytes ?? s.bytes), 0),
    medianMs: percentile(ms, 50),
    p95Ms: percentile(ms, 95),
  };
}

export function summarize(samples: Sample[]): { total: Stats; byRpc: Record<string, Stats> } {
  const byRpc: Record<string, Stats> = {};
  for (const rpc of new Set(samples.map((s) => s.rpc)))
    byRpc[rpc] = stats(samples.filter((s) => s.rpc === rpc));
  return { total: stats(samples), byRpc };
}

/** Taille compressée d'une réponse, calculée une fois par contenu identique (lecture, longueur). */
const gzipCache = new Map<string, number>();
function gzipSize(rpc: string, body: Buffer): number {
  const key = `${rpc}:${body.length}`;
  let size = gzipCache.get(key);
  if (size === undefined) {
    size = gzipSync(body).length;
    gzipCache.set(key, size);
  }
  return size;
}

/** Corps d'une réponse qui ne contient aucune donnée de tournoi (adresse courte inconnue, planning non publié). */
export function isEmptyTournamentReply(body: unknown): boolean {
  return body === null || body === undefined || (Array.isArray(body) && body.length === 0);
}

const rpcInit = (anonKey: string, slug: string): RequestInit => ({
  method: "POST",
  // Jamais de redirection : seule l'adresse locale vérifiée est interrogée.
  redirect: "error",
  headers: {
    apikey: anonKey,
    authorization: `Bearer ${anonKey}`,
    "content-type": "application/json",
    "accept-encoding": "identity",
  },
  body: JSON.stringify({ p_slug: slug }),
});

/** Avant le test : le tournoi doit exister et avoir un planning publié, sinon arrêt immédiat. */
async function checkTournament(base: URL, slug: string, anonKey: string) {
  for (const rpc of ["public_schedule", "public_results"]) {
    const res = await fetch(new URL(`/rest/v1/rpc/${rpc}`, base), rpcInit(anonKey, slug));
    const body: unknown = res.ok ? await res.json() : null;
    if (!res.ok || isEmptyTournamentReply(body))
      throw new Error(`Tournoi « ${slug} » introuvable dans la base locale, ou planning non publié (${rpc}).`);
  }
}

async function run(opts: Options, anonKey: string) {
  const base = assertLocalUrl(opts.url);
  await checkTournament(base, opts.slug, anonKey);
  const samples: Sample[] = [];
  const intervalMs = opts.intervalSeconds * 1000;
  const endAt = Date.now() + opts.minutes * 60_000;
  const timers: ReturnType<typeof setInterval>[] = [];
  const inflight = new Set<Promise<void>>();

  const call = (rpc: string) => {
    const p = (async () => {
      const startedAt = performance.now();
      try {
        const res = await fetch(new URL(`/rest/v1/rpc/${rpc}`, base), rpcInit(anonKey, opts.slug));
        const body = Buffer.from(await res.arrayBuffer());
        samples.push({
          rpc,
          ms: performance.now() - startedAt,
          bytes: body.length,
          gzipBytes: gzipSize(rpc, body),
          ok: res.ok,
        });
      } catch {
        samples.push({ rpc, ms: performance.now() - startedAt, bytes: 0, ok: false });
      }
    })();
    inflight.add(p);
    void p.finally(() => inflight.delete(p));
    return p;
  };

  /** Lecture périodique d'un téléphone : tour sauté si la précédente n'est pas finie (comme le navigateur). */
  const every = (rpc: string, ms: number) => {
    let busy = call(rpc);
    let done = false;
    void busy.finally(() => (done = true));
    timers.push(
      setInterval(() => {
        if (Date.now() >= endAt || !done) return;
        done = false;
        busy = call(rpc);
        void busy.finally(() => (done = true));
      }, ms),
    );
  };

  const startReader = () => {
    for (const feed of READER_FEEDS) {
      if (feed.every === "once") void call(feed.rpc);
      else every(feed.rpc, feed.every === "interval" ? intervalMs : feed.every);
    }
  };

  // Ouvertures réparties sur le premier intervalle : les téléphones ne sont pas synchronisés.
  for (let i = 0; i < opts.readers; i++) setTimeout(startReader, Math.floor((i * intervalMs) / opts.readers));

  const progress = setInterval(() => {
    const t = summarize(samples).total;
    console.log(`… ${t.requests} requêtes, ${t.errors} erreurs, ${(t.bytes / 1e6).toFixed(1)} Mo reçus`);
  }, 30_000);
  await new Promise((resolve) => setTimeout(resolve, opts.minutes * 60_000));
  for (const t of timers) clearInterval(t);
  clearInterval(progress);
  await Promise.all(inflight);
  return summarize(samples);
}

function print(opts: Options, result: ReturnType<typeof summarize>) {
  const mo = (b: number) => (b / 1e6).toFixed(1);
  console.log(
    `\n${opts.readers} lecteurs, ${opts.minutes} min, rafraîchissement ${opts.intervalSeconds} s, tournoi « ${opts.slug} »`,
  );
  console.log("lecture               requêtes  erreurs  reçu (Mo)  gzip (Mo)  médiane (ms)  95e centile (ms)");
  const rows = [...Object.entries(result.byRpc), ["TOTAL", result.total] as const];
  for (const [rpc, s] of rows)
    console.log(
      `${rpc.padEnd(20)} ${String(s.requests).padStart(9)} ${String(s.errors).padStart(8)} ${mo(s.bytes).padStart(10)} ${mo(s.gzipBytes).padStart(10)} ${s.medianMs.toFixed(0).padStart(13)} ${s.p95Ms.toFixed(0).padStart(17)}`,
    );
  console.log(JSON.stringify({ options: { ...opts }, ...result }));
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!anonKey) throw new Error("NEXT_PUBLIC_SUPABASE_ANON_KEY est requis (clé anonyme de la base locale).");
  print(opts, await run(opts, anonKey));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
