import { Pool, type PoolClient } from "pg";
import { afterAll } from "vitest";

const connectionString =
  process.env.TEST_DATABASE_URL ??
  "postgres://postgres@127.0.0.1:54329/postgres";

const pool = new Pool({ connectionString });

afterAll(async () => {
  await pool.end();
});

export type Query = <T = Record<string, unknown>>(
  sql: string,
  params?: unknown[],
) => Promise<T[]>;

/** Connexion superuser (hors RLS). */
export const db: { query: Query } = {
  async query<T>(sql: string, params?: unknown[]) {
    const res = await pool.query(sql, params);
    return res.rows as T[];
  },
};

export async function createUser(
  opts: { email?: string; confirmed?: boolean; anonymous?: boolean } = {},
): Promise<string> {
  const { confirmed = true, anonymous = false } = opts;
  const email =
    opts.email ?? (anonymous ? null : `u-${crypto.randomUUID()}@test.local`);
  const rows = await db.query<{ id: string }>(
    `insert into auth.users (email, email_confirmed_at, is_anonymous)
     values ($1, $2, $3) returning id`,
    [email, confirmed ? new Date().toISOString() : null, anonymous],
  );
  return rows[0].id;
}

async function claimsFor(userId: string | null): Promise<Record<string, unknown>> {
  if (userId === null) return { role: "anon" };
  const u = await db.query<{ is_anonymous: boolean }>(
    "select is_anonymous from auth.users where id = $1",
    [userId],
  );
  return {
    sub: userId,
    role: "authenticated",
    ...(u[0]?.is_anonymous ? { is_anonymous: true } : {}),
  };
}

export type UserTx = {
  q: Query;
  commit: () => Promise<void>;
  rollback: () => Promise<void>;
};

/**
 * Ouvre une transaction sous le rôle `authenticated` (ou `anon` si userId est
 * null), avec les claims JWT correspondants, et la laisse ouverte : l'appelant
 * doit appeler `commit` ou `rollback` (qui libèrent la connexion). Sert aux
 * tests de concurrence.
 */
export async function beginAsUser(userId: string | null): Promise<UserTx> {
  const client: PoolClient = await pool.connect();
  let released = false;
  const end = async (cmd: "commit" | "rollback") => {
    if (released) return;
    released = true;
    try {
      await client.query(cmd);
    } finally {
      client.release();
    }
  };
  try {
    await client.query("begin");
    await client.query(`set local role ${userId === null ? "anon" : "authenticated"}`);
    await client.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify(await claimsFor(userId)),
    ]);
  } catch (err) {
    await end("rollback");
    throw err;
  }
  return {
    q: async <R>(sql: string, params?: unknown[]) =>
      (await client.query(sql, params)).rows as R[],
    commit: () => end("commit"),
    rollback: () => end("rollback"),
  };
}

/** Comme beginAsUser, sous le rôle `service_role` (sans claims) : transaction laissée ouverte. */
export async function beginAsServiceRole(): Promise<UserTx> {
  const client: PoolClient = await pool.connect();
  let released = false;
  const end = async (cmd: "commit" | "rollback") => {
    if (released) return;
    released = true;
    try {
      await client.query(cmd);
    } finally {
      client.release();
    }
  };
  try {
    await client.query("begin");
    await client.query("set local role service_role");
  } catch (err) {
    await end("rollback");
    throw err;
  }
  return {
    q: async <R>(sql: string, params?: unknown[]) => (await client.query(sql, params)).rows as R[],
    commit: () => end("commit"),
    rollback: () => end("rollback"),
  };
}

/**
 * Exécute `fn` dans une transaction sous le rôle `authenticated` (ou `anon`
 * si userId est null), avec les claims JWT correspondants. Rollback toujours.
 */
export async function asUser<T>(
  userId: string | null,
  fn: (q: Query) => Promise<T>,
): Promise<T> {
  const tx = await beginAsUser(userId);
  try {
    return await fn(tx.q);
  } finally {
    await tx.rollback();
  }
}

/** Exécute `fn` dans une transaction sous le rôle `service_role` (sans claims). Rollback toujours. */
export async function asServiceRole<T>(fn: (q: Query) => Promise<T>): Promise<T> {
  const client: PoolClient = await pool.connect();
  try {
    await client.query("begin");
    await client.query("set local role service_role");
    return await fn(async <R>(sql: string, params?: unknown[]) =>
      (await client.query(sql, params)).rows as R[]);
  } finally {
    try {
      await client.query("rollback");
    } finally {
      client.release();
    }
  }
}

/** Réussit si la promesse échoue avec 42501 (droits) ou P0001 (exception de fonction). */
export async function expectDenied(p: Promise<unknown>): Promise<void> {
  try {
    await p;
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === "42501" || code === "P0001") return;
    throw new Error(`Erreur SQL inattendue (code ${code}): ${(err as Error).message}`);
  }
  throw new Error("Accès refusé attendu, mais la requête a réussi");
}

/** Réussit si la promesse échoue avec une exception de fonction (P0001) dont le message est exactement `message`. */
export async function expectRaise(p: Promise<unknown>, message: string): Promise<void> {
  try {
    await p;
  } catch (err) {
    const e = err as { code?: string; message?: string };
    if (e.code === "P0001" && e.message === message) return;
    throw new Error(`Attendu P0001 « ${message} », reçu ${e.code} « ${e.message} »`);
  }
  throw new Error(`Exception « ${message} » attendue, mais la requête a réussi`);
}

/** Attend qu'au moins une session soit bloquée sur un verrou (tests de concurrence). */
export async function waitForLockWait(timeoutMs = 5000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const rows = await db.query(
      "select 1 from pg_stat_activity where wait_event_type = 'Lock' and datname = current_database()",
    );
    if (rows.length > 0) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("Aucune session en attente de verrou");
}
