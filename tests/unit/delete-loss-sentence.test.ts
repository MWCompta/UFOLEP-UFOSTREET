import { describe, expect, it } from "vitest";
import { lossSentence } from "@/lib/tournaments/loss-sentence";

describe("lossSentence", () => {
  it("compte équipes et joueur·ses, sans joueur·se seul·e", () => {
    expect(lossSentence(2, 7, 0)).toBe("2 équipes et 7 joueur·ses inscrits seront supprimés.");
  });
  it("ajoute les joueur·ses seul·es disponibles", () => {
    expect(lossSentence(2, 7, 3)).toBe(
      "2 équipes, 7 joueur·ses inscrits et 3 joueur·ses seul·es seront supprimés.",
    );
  });
  it("accorde le singulier", () => {
    expect(lossSentence(1, 1, 1)).toBe("1 équipe, 1 joueur·se inscrit et 1 joueur·se seul·e seront supprimés.");
  });
  it("aucune équipe mais des joueur·ses seul·es", () => {
    expect(lossSentence(0, 0, 4)).toBe(
      "0 équipe, 0 joueur·se inscrit et 4 joueur·ses seul·es seront supprimés.",
    );
  });
  it("comptage illisible : phrase sans chiffres qui mentionne les joueur·ses seul·es", () => {
    const generic = "Les équipes, joueur·ses inscrits et joueur·ses seul·es seront supprimés.";
    expect(lossSentence(null, 7, 0)).toBe(generic);
    expect(lossSentence(2, 7, null)).toBe(generic);
  });
});
