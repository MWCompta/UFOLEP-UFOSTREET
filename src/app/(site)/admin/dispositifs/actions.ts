"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { ThemeFormState } from "@/components/admin/ThemeEditor";
import { HERO_IMAGES_MAX, type ThemeContact, validateStoredTheme, validateTheme } from "@/domain/theme/tokens";
import { moveHeroImage as moveInList, withoutHeroImage } from "@/lib/admin/hero-images";
import { hasImageSignature, logoExtension } from "@/lib/admin/logo";
import { requireArchitect } from "@/lib/auth/session";
import { createServerSupabase } from "@/lib/supabase/server";

const COLOR_KEYS = [
  "primary",
  "onPrimary",
  "secondary",
  "onSecondary",
  "accent",
  "background",
  "surface",
  "text",
  "muted",
] as const;

const CONTACT_KEYS = ["name", "phone", "instagram", "facebook"] as const;

const str = (formData: FormData, name: string) => String(formData.get(name) ?? "");

/** Contact du bas de page lu du formulaire : champs vides omis, contact absent s'ils le sont tous. */
function contactFrom(formData: FormData): ThemeContact | undefined {
  const entries = CONTACT_KEYS.map((k) => [k, str(formData, `contact.${k}`).trim()] as const).filter(([, v]) => v);
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

const idSchema = z.string().uuid();

export async function saveTheme(_prev: ThemeFormState, formData: FormData): Promise<ThemeFormState> {
  await requireArchitect();
  const id = idSchema.safeParse(str(formData, "programId"));
  if (!id.success) return { errors: ["Dispositif inconnu."], saved: false };

  const supabase = await createServerSupabase();
  const { data: program } = await supabase.from("programs").select("theme").eq("id", id.data).maybeSingle();
  if (!program) return { errors: ["Dispositif inconnu."], saved: false };
  // Le logo et les photos d'accueil ne sont jamais lus du formulaire : on conserve les valeurs en base.
  const current = (program.theme ?? {}) as { logoPath?: string | null; heroImages?: unknown };

  const result = validateTheme({
    colors: Object.fromEntries(COLOR_KEYS.map((k) => [k, str(formData, `color.${k}`).trim()])),
    fonts: { heading: str(formData, "font.heading"), body: str(formData, "font.body") },
    logoPath: current.logoPath ?? null,
    heroImages: current.heroImages,
    contact: contactFrom(formData),
  });
  if (!result.ok) return { errors: result.errors, saved: false };

  const { error } = await supabase.from("programs").update({ theme: result.theme }).eq("id", id.data);
  if (error) return { errors: ["Enregistrement impossible, réessayez."], saved: false };
  revalidatePath("/", "layout");
  return { errors: [], saved: true };
}

/** Fichier image accepté (PNG, JPEG ou WebP, 1 Mo, signature conforme) et son extension, ou null. */
async function checkedImage(entry: FormDataEntryValue | null): Promise<{ file: File; ext: string } | null> {
  if (!(entry instanceof File)) return null;
  const ext = logoExtension(entry);
  if (!ext) return null;
  const head = new Uint8Array(await entry.slice(0, 12).arrayBuffer());
  return hasImageSignature(head, entry.type) ? { file: entry, ext } : null;
}

export async function uploadLogo(formData: FormData) {
  await requireArchitect();
  const id = idSchema.safeParse(str(formData, "programId"));
  if (!id.success) redirect("/admin/dispositifs?erreur=INVALID_FORM");
  const back = `/admin/dispositifs/${id.data}`;

  const image = await checkedImage(formData.get("logo"));
  if (!image) redirect(`${back}?erreur=LOGO_INVALID`);
  const { file, ext } = image;

  const supabase = await createServerSupabase();
  const { data: program } = await supabase.from("programs").select("slug, theme").eq("id", id.data).maybeSingle();
  if (!program) redirect("/admin/dispositifs?erreur=INVALID_FORM");

  const bucket = supabase.storage.from("program-assets");
  const path = `${program.slug}/logo-${Date.now()}.${ext}`;
  const { error: uploadError } = await bucket.upload(path, file, { contentType: file.type, upsert: false });
  if (uploadError) redirect(`${back}?erreur=LOGO_UPLOAD`);

  const discardUpload = async () => {
    const { error } = await bucket.remove([path]);
    if (error) console.error("Impossible de supprimer le logo orphelin", path, error);
  };

  const next = validateStoredTheme({ ...(program.theme as object), logoPath: path });
  if (!next.ok) {
    await discardUpload();
    redirect(`${back}?erreur=LOGO_UPLOAD`);
  }
  const { error } = await supabase.from("programs").update({ theme: next.theme }).eq("id", id.data);
  if (error) {
    await discardUpload();
    redirect(`${back}?erreur=LOGO_UPLOAD`);
  }

  const previous = (program.theme as { logoPath?: string | null } | null)?.logoPath;
  if (previous && previous.startsWith(`${program.slug}/`)) {
    const { error: removeError } = await bucket.remove([previous]);
    if (removeError) console.error("Impossible de supprimer l'ancien logo", previous, removeError);
  }
  revalidatePath("/", "layout");
  redirect(`${back}?ok=1`);
}

const heroListOf = (theme: unknown): string[] => {
  const list = (theme as { heroImages?: unknown } | null)?.heroImages;
  return Array.isArray(list) ? list.filter((p): p is string => typeof p === "string") : [];
};

export async function uploadHeroImage(formData: FormData) {
  await requireArchitect();
  const id = idSchema.safeParse(str(formData, "programId"));
  if (!id.success) redirect("/admin/dispositifs?erreur=INVALID_FORM");
  const back = `/admin/dispositifs/${id.data}`;

  const image = await checkedImage(formData.get("photo"));
  if (!image) redirect(`${back}?erreur=HERO_INVALID`);

  const supabase = await createServerSupabase();
  const { data: program } = await supabase.from("programs").select("slug, theme").eq("id", id.data).maybeSingle();
  if (!program) redirect("/admin/dispositifs?erreur=INVALID_FORM");
  const current = heroListOf(program.theme);
  // Contrôle avant l'envoi : inutile de stocker une photo au-delà du maximum.
  if (current.length >= HERO_IMAGES_MAX) redirect(`${back}?erreur=HERO_LIMIT`);

  const bucket = supabase.storage.from("program-assets");
  const path = `${program.slug}/hero-${Date.now()}.${image.ext}`;
  const { error: uploadError } = await bucket.upload(path, image.file, { contentType: image.file.type, upsert: false });
  if (uploadError) redirect(`${back}?erreur=HERO_UPLOAD`);

  const discardUpload = async () => {
    const { error } = await bucket.remove([path]);
    if (error) console.error("Impossible de supprimer la photo orpheline", path, error);
  };

  const next = validateStoredTheme({ ...(program.theme as object), heroImages: [...current, path] });
  if (!next.ok) {
    await discardUpload();
    redirect(`${back}?erreur=HERO_UPLOAD`);
  }
  const { error } = await supabase.from("programs").update({ theme: next.theme }).eq("id", id.data);
  if (error) {
    await discardUpload();
    redirect(`${back}?erreur=HERO_UPLOAD`);
  }
  revalidatePath("/", "layout");
  redirect(`${back}?ok=1`);
}

/** Retire (`intent=remove`) ou déplace (`intent=up|down`) une photo d'accueil. */
export async function changeHeroImage(formData: FormData) {
  await requireArchitect();
  const id = idSchema.safeParse(str(formData, "programId"));
  if (!id.success) redirect("/admin/dispositifs?erreur=INVALID_FORM");
  const back = `/admin/dispositifs/${id.data}`;
  const path = str(formData, "path");
  const intent = str(formData, "intent");

  const supabase = await createServerSupabase();
  const { data: program } = await supabase.from("programs").select("slug, theme").eq("id", id.data).maybeSingle();
  if (!program) redirect("/admin/dispositifs?erreur=INVALID_FORM");

  const current = heroListOf(program.theme);
  const list =
    intent === "remove"
      ? withoutHeroImage(current, path)
      : intent === "up" || intent === "down"
        ? moveInList(current, path, intent)
        : null;
  if (!list) redirect(`${back}?erreur=INVALID_FORM`);
  const next = validateStoredTheme({ ...(program.theme as object), heroImages: list });
  if (!next.ok) redirect(`${back}?erreur=INVALID_FORM`);
  const { error } = await supabase.from("programs").update({ theme: next.theme }).eq("id", id.data);
  if (error) redirect(`${back}?erreur=HERO_UPLOAD`);

  // Le fichier n'est supprimé qu'une fois retiré du thème (jamais une photo d'un autre dispositif).
  if (intent === "remove" && path.startsWith(`${program.slug}/`)) {
    const { error: removeError } = await supabase.storage.from("program-assets").remove([path]);
    if (removeError) console.error("Impossible de supprimer la photo d'accueil", path, removeError);
  }
  revalidatePath("/", "layout");
  redirect(`${back}?ok=1`);
}
