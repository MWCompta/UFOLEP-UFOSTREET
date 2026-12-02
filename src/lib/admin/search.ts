/**
 * Nettoie une saisie de recherche avant de l'insérer dans un filtre PostgREST `or(...)` avec `ilike` :
 * retire les caractères de syntaxe du filtre (virgule, parenthèses, guillemets, antislash)
 * et les jokers (`*`, `%`). Les points, apostrophes et `_` sont conservés.
 */
export function cleanSearch(q: string): string {
  return q.replace(/[,()"\\*%]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
}
