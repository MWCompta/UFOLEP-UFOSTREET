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

/**
 * Exécute `fn` dans une transaction sous le rôle `authenticated` (ou `anon`
 * si userId est null), avec les claims JWT correspondants. Rollback toujours.
 */
export async function asUser<T>(
  userId: string | null,
  fn: (q: Query) => Promise<T>,
): Promise<T> {
  const client: PoolClient = await pool.connect();
  try {
    await client.query("begin");
    const role = userId === null ? "anon" : "authenticated";
    await client.query(`set local role ${role}`);
    let claims: Record<string, unknown> = { role: "anon" };
    if (userId !== null) {
      const u = await db.query<{ is_anonymous: boolean }>(
        "select is_anonymous from auth.users where id = $1",
        [userId],
      );
      claims = {
        sub: userId,
        role: "authenticated",
        ...(u[0]?.is_anonymous ? { is_anonymous: true } : {}),
      };
    }
    await client.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify(claims),
    ]);
    const q: Query = async <R>(sql: string, params?: unknown[]) =>
      (await client.query(sql, params)).rows as R[];
    return await fn(q);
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
