import type { HelpSection } from "@/content/aide/sections";

/** Texte comparable : sans accents, en minuscules (« Équipes » → « equipes »). */
export function normalize(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/**
 * Recherche de la page Aide (fonction pure) : chaque mot de la requête doit figurer, sans tenir compte
 * des accents ni de la casse. Une section dont le texte (titre, intro, points bloquants, fiche) contient tous
 * les mots est gardée entière ; sinon elle est gardée pour ses questions dont la question ou la réponse
 * contient tous les mots, celles-là seulement. Requête vide : tout.
 */
export function filterHelp(sections: HelpSection[], query: string): HelpSection[] {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return sections;
  const all = (text: string) => words.every((w) => text.includes(w));
  return sections.flatMap((s) => {
    const checklist = s.checklist
      ? [s.checklist.title, ...s.checklist.steps.flatMap((step) => [step.title, ...step.items])]
      : [];
    const head = normalize([s.title, s.intro, ...s.blockers, ...checklist].join(" "));
    if (all(head)) return [s];
    const faq = s.faq.filter((f) => all(normalize(`${f.q} ${f.a}`)));
    return faq.length > 0 ? [{ ...s, faq }] : [];
  });
}
