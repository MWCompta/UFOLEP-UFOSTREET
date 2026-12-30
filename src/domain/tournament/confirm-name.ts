/**
 * Forme de comparaison d'un nom retapé pour confirmer une action définitive : sans casse ni accents,
 * espaces (insécables compris) réduits, apostrophes et tirets typographiques ramenés à leur forme
 * simple, ligatures et signe × écrits en lettres, espaces des guillemets français ignorés. Les claviers
 * de téléphone mettent une majuscule au premier mot et remplacent ' par ’ ; la police des titres
 * n'affiche que des majuscules.
 */
function confirmKey(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[\u2018\u2019\u02bc\u2032]/g, "'")
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[œŒ]/g, "oe")
    .replace(/[æÆ]/g, "ae")
    .replace(/×/g, "x")
    .replace(/«\s*/g, "«")
    .replace(/\s*»/g, "»")
    .replace(/\s+/gu, " ")
    .trim()
    .toLocaleLowerCase("fr");
}

/** Le nom retapé désigne-t-il bien `name` ? Un nom vide ne confirme jamais. */
export function sameConfirmName(typed: string, name: string): boolean {
  const key = confirmKey(typed);
  return key !== "" && key === confirmKey(name);
}
