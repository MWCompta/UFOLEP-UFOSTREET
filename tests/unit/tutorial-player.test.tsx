import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { TourPlayer } from "@/components/tutorial/TourPlayer";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams("visite=decouverte") }));
vi.mock("@/lib/tutorial/actions", () => ({ markTourSeen: vi.fn() }));

const steps = [{ target: null, title: "Bienvenue", body: "Texte." }];

describe("TourPlayer", () => {
  it("rendu serveur : rien, la page n'est jamais couverte par une bulle inactive (ni sans JavaScript)", () => {
    expect(renderToStaticMarkup(<TourPlayer tourId="decouverte" steps={steps} autoStart />)).toBe("");
    expect(renderToStaticMarkup(<TourPlayer tourId="decouverte" steps={steps} autoStart={false} replay />)).toBe("");
  });
});
