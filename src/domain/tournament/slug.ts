const MAX_LENGTH = 80;

function slugify(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Ex. « rdv-luneville-2027-04-23-ab12 » ; ≤ 80 caractères (le nom est tronqué en premier). */
export function tournamentSlug(name: string, startsOn: string, suffix: string): string {
  const tail = [startsOn, slugify(suffix)].filter(Boolean).join("-");
  const room = Math.max(0, MAX_LENGTH - tail.length - 1);
  const head = slugify(name).slice(0, room).replace(/-+$/, "");
  return [head, tail].filter(Boolean).join("-");
}
