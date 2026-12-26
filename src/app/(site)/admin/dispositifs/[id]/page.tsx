import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { HeroImagesEditor } from "@/components/admin/HeroImagesEditor";
import { ThemeEditor } from "@/components/admin/ThemeEditor";
import { Flash } from "@/components/ui/Flash";
import { resolveTheme } from "@/domain/theme/tokens";
import { requireArchitect } from "@/lib/auth/session";
import { programAssetUrl, programLogoUrl } from "@/lib/theme/program-theme";
import { createServerSupabase } from "@/lib/supabase/server";
import { changeHeroImage, saveTheme, uploadHeroImage, uploadLogo } from "../actions";
import { SectionTitle } from "@/components/ui/SectionTitle";

export default async function DispositifPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ erreur?: string; ok?: string }>;
}) {
  await requireArchitect();
  const { id } = await params;
  const { erreur, ok } = await searchParams;
  if (!z.string().uuid().safeParse(id).success) notFound();

  const supabase = await createServerSupabase();
  const { data: program } = await supabase.from("programs").select("id, name, theme").eq("id", id).maybeSingle();
  if (!program) notFound();

  const theme = resolveTheme(program.theme);
  const logoUrl = programLogoUrl(theme.logoPath);

  return (
    <>
      <Link href="/admin/dispositifs" className="self-start text-sm font-semibold underline">
        <span aria-hidden="true">←</span> Dispositifs
      </Link>
      <SectionTitle as="h1">{program.name}</SectionTitle>
      <Flash erreur={erreur} ok={ok} />
      <ThemeEditor
        programId={program.id}
        initial={theme}
        logoUrl={logoUrl}
        action={saveTheme}
        logoAction={uploadLogo}
      />
      <HeroImagesEditor
        programId={program.id}
        photos={theme.heroImages.map((path) => ({ path, url: programAssetUrl(path) }))}
        uploadAction={uploadHeroImage}
        changeAction={changeHeroImage}
      />
    </>
  );
}
