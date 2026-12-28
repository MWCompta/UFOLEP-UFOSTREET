import { describe, expect, it } from "vitest";
import type { HelpSection } from "@/content/aide/sections";
import { filterHelp } from "@/lib/aide/filter";

const S: HelpSection[] = [
  {
    id: "equipes",
    title: "Équipes",
    intro: "Toutes les équipes du tournoi.",
    blockers: ["Seules les équipes confirmées sont planifiées."],
    faq: [
      { q: "Comment confirmer une équipe ?", a: "Bouton « Confirmer »." },
      { q: "Comment importer un fichier ?", a: "Bouton « Importer / modèle Excel »." },
    ],
  },
  {
    id: "staff",
    title: "Staff",
    intro: "Les bénévoles accèdent sans compte.",
    blockers: [],
    faq: [
      { q: "Comment donner un lien au staff ?", a: "Créez un accès." },
      { q: "Le lien a expiré ?", a: "Créez-en un autre." },
      { q: "Qui voit les prénoms ?", a: "Le chargé·e seulement." },
    ],
  },
  {
    id: "jour-j",
    title: "Le jour J",
    intro: "Accueil et table de marque.",
    blockers: [],
    faq: [{ q: "Comment afficher le QR code ?", a: "Depuis l'onglet Staff." }],
    checklist: { title: "Fiche du jour J", steps: [{ title: "La veille", items: ["Imprimer les fiches d'atelier."] }] },
  },
];

describe("filterHelp", () => {
  it("requête vide : tout", () => expect(filterHelp(S, "  ")).toEqual(S));
  it("sans accents ni casse : « equipe » trouve « Équipes »", () =>
    expect(filterHelp(S, "equipe").map((s) => s.id)).toContain("equipes"));
  it("majuscules : « qr » trouve « QR code »", () => expect(filterHelp(S, "qr").map((s) => s.id)).toEqual(["jour-j"]));
  it("chaque mot doit figurer", () => expect(filterHelp(S, "qr inexistant")).toEqual([]));
  it("section gardée par ses questions : seules les questions qui correspondent", () => {
    const r = filterHelp(S, "lien staff");
    const staff = r.find((s) => s.id === "staff")!;
    expect(staff.faq.every((f) => /staff/i.test(f.q + f.a))).toBe(true);
    expect(staff.faq.map((f) => f.q)).toEqual(["Comment donner un lien au staff ?"]);
  });
  it("section gardée par son titre, son intro ou un point bloquant : toutes ses questions", () => {
    expect(filterHelp(S, "benevoles")[0].faq).toHaveLength(3);
    expect(filterHelp(S, "planifiees")[0].faq).toHaveLength(2);
  });
  it("section gardée par une étape de sa fiche : toutes ses questions", () => {
    const r = filterHelp(S, "fiches imprimer");
    expect(r.map((s) => s.id)).toEqual(["jour-j"]);
    expect(r[0].faq).toHaveLength(1);
  });
  it("ne modifie pas les sections reçues", () => {
    filterHelp(S, "lien staff");
    expect(S[1].faq).toHaveLength(3);
  });
});
