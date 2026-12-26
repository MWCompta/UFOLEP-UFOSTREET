import { beforeEach, describe, expect, it, vi } from "vitest";
import { PROVISIONAL_UFOSTREET_THEME, resolveTheme, validateStoredTheme, validateTheme } from "@/domain/theme/tokens";

// Thème enregistré avant les paires du module 7 : texte discret à 4.83:1 sur blanc, 4.39:1 sur le papier.
const STORED = {
  ...PROVISIONAL_UFOSTREET_THEME,
  colors: { ...PROVISIONAL_UFOSTREET_THEME.colors, muted: "#6B7280", surface: "#FFFFFF" },
  logoPath: "ufostreet/logo-1.png",
  heroImages: ["ufostreet/hero-1.webp"],
  contact: { name: "Comité" },
};

const PROGRAM_ID = "00000000-0000-4000-8000-0000000000a1";
const updates: unknown[] = [];
const upload = vi.fn(async () => ({ error: null }));
const remove = vi.fn(async () => ({ error: null }));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabase: async () => ({
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { slug: "ufostreet", theme: STORED } }) }) }),
      update: (row: unknown) => {
        updates.push(row);
        return { eq: async () => ({ error: null }) };
      },
    }),
    storage: { from: () => ({ upload, remove }) },
  }),
}));
vi.mock("@/lib/auth/session", () => ({ requireArchitect: vi.fn(async () => ({ id: "u" })) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const { saveTheme, uploadHeroImage } = await import("@/app/(site)/admin/dispositifs/actions");

/** URL de redirection d'une action (redirect() lance une erreur dont le digest porte l'URL). */
async function redirectedTo(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    const digest = (e as { digest?: string }).digest ?? "";
    if (digest.startsWith("NEXT_REDIRECT")) return digest.split(";")[2];
    throw e;
  }
  throw new Error("redirection attendue");
}

beforeEach(() => {
  updates.length = 0;
  upload.mockClear();
  remove.mockClear();
});

describe("thème enregistré avant les paires de contraste du module 7", () => {
  it("reste utilisé tel quel à la lecture (logo, photos, contact compris)", () => {
    expect(validateStoredTheme(STORED).ok).toBe(true);
    const theme = resolveTheme(STORED);
    expect(theme.colors.muted).toBe("#6B7280");
    expect(theme.logoPath).toBe("ufostreet/logo-1.png");
    expect(theme.heroImages).toEqual(["ufostreet/hero-1.webp"]);
    expect(theme.contact).toEqual({ name: "Comité" });
  });

  it("une paire d'origine non respectée écarte toujours le thème", () => {
    const bad = { ...STORED, colors: { ...STORED.colors, text: "#BBBBBB" } };
    expect(validateStoredTheme(bad).ok).toBe(false);
    expect(resolveTheme(bad)).toBe(PROVISIONAL_UFOSTREET_THEME);
  });

  it("l'enregistrement par l'architecte est refusé avec le message de contraste", async () => {
    expect(validateTheme(STORED).ok).toBe(false);
    const form = new FormData();
    form.set("programId", PROGRAM_ID);
    for (const [k, v] of Object.entries(STORED.colors)) form.set(`color.${k}`, v);
    form.set("font.heading", STORED.fonts.heading);
    form.set("font.body", STORED.fonts.body);
    const state = await saveTheme({ errors: [], saved: false }, form);
    expect(state.saved).toBe(false);
    expect(state.errors).toEqual([expect.stringContaining("le texte discret et le fond papier (4.3:1")]);
    expect(updates).toHaveLength(0);
  });

  it("l'envoi d'une photo d'accueil réussit et garde le reste du thème", async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 1, 2, 3]);
    const form = new FormData();
    form.set("programId", PROGRAM_ID);
    form.set("photo", new File([png], "hero.png", { type: "image/png" }));
    expect(await redirectedTo(uploadHeroImage(form))).toBe(`/admin/dispositifs/${PROGRAM_ID}?ok=1`);
    expect(upload).toHaveBeenCalledTimes(1);
    expect(remove).not.toHaveBeenCalled();
    const saved = (updates[0] as { theme: typeof STORED }).theme;
    expect(saved.heroImages).toEqual(["ufostreet/hero-1.webp", expect.stringMatching(/^ufostreet\/hero-\d+\.png$/)]);
    expect(saved.colors.muted).toBe("#6B7280");
    expect(saved.logoPath).toBe("ufostreet/logo-1.png");
  });
});
