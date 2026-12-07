/**
 * PostgREST tronque toute réponse à `max_rows` lignes (1000 en local, voir
 * supabase/config.jsonc, comme sur Supabase hébergé) sans le signaler. Une
 * lecture qui peut dépasser cette taille doit donc paginer : on lit des pages
 * de PAGE_SIZE lignes jusqu'à une page incomplète. La requête doit avoir un
 * ordre total (par exemple sur la clé primaire) pour que les pages ne se
 * chevauchent pas.
 */
export const PAGE_SIZE = 1000;

type PageResult<T> = { data: T[] | null; error: { message: string } | null };

/** Toutes les lignes ; `page(from, to)` applique `.range(from, to)` à la requête. */
export async function fetchAllPages<T>(
  page: (from: number, to: number) => PromiseLike<PageResult<T>>,
  pageSize = PAGE_SIZE,
): Promise<{ data: T[]; error: { message: string } | null }> {
  const rows: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await page(from, from + pageSize - 1);
    if (error) return { data: rows, error };
    const chunk = data ?? [];
    rows.push(...chunk);
    if (chunk.length < pageSize) return { data: rows, error: null };
  }
}
