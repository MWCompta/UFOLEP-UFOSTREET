"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { ThemeFormState } from "@/components/admin/ThemeEditor";
import { validateTheme } from "@/domain/theme/tokens";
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

const str = (formData: FormData, name: string) => String(formData.get(name) ?? "");
const idSchema = z.string().uuid();

export async function saveTheme(_prev: ThemeFormState, formData: FormData): Promise<ThemeFormState> {
  await requireArchitect();
  const id = idSchema.safeParse(str(formData, "programId"));
  if (!id.success) return { errors: ["Dispositif inconnu."], saved: false };

  const supabase = await createServerSupabase();
  const { data: program } = await supabase.from("programs").select("theme").eq("id", id.data).maybeSingle();
  if (!program) return { errors: ["Dispositif inconnu."], saved: false };
  // Le logo n'est jamais lu du formulaire : on conserve la valeur en base.
  const currentLogo = (program.theme as { logoPath?: string | null } | null)?.logoPath ?? null;

  const result = validateTheme({
    colors: Object.fromEntries(COLOR_KEYS.map((k) => [k, str(formData, `color.${k}`).trim()])),
    fonts: { heading: str(formData, "font.heading"), body: str(formData, "font.body") },
    logoPath: currentLogo,
  });
  if (!result.ok) return { errors: result.errors, saved: false };

  const { error } = await supabase.from("programs").update({ theme: result.theme }).eq("id", id.data);
  if (error) return { errors: ["Enregistrement impossible, réessayez."], saved: false };
  revalidatePath("/", "layout");
  return { errors: [], saved: true };
}

export async function uploadLogo(formData: FormData) {
  await requireArchitect();
  const id = idSchema.safeParse(str(formData, "programId"));
  if (!id.success) redirect("/admin/dispositifs?erreur=INVALID_FORM");
  const back = `/admin/dispositifs/${id.data}`;

  const file = formData.get("logo");
  if (!(file instanceof File)) redirect(`${back}?erreur=LOGO_INVALID`);
  const ext = logoExtension(file);
  if (!ext) redirect(`${back}?erreur=LOGO_INVALID`);
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (!hasImageSignature(head, file.type)) redirect(`${back}?erreur=LOGO_INVALID`);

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

  const next = validateTheme({ ...(program.theme as object), logoPath: path });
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
