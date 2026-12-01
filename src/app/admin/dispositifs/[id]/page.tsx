import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ThemeEditor } from "@/components/admin/ThemeEditor";
import { Flash } from "@/components/ui/Flash";
import { resolveTheme } from "@/domain/theme/tokens";
import { requireArchitect } from "@/lib/auth/session";
import { createServerSupabase } from "@/lib/supabase/server";
import { saveTheme, uploadLogo } from "../actions";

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
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const logoUrl =
    theme.logoPath && base ? `${base}/storage/v1/object/public/program-assets/${theme.logoPath}` : null;

  return (
    <>
      <Link href="/admin/dispositifs" className="text-sm text-primary underline">
        ← Dispositifs
      </Link>
      <h1 className="font-heading text-3xl">{program.name}</h1>
      <Flash erreur={erreur} ok={ok} />
      <ThemeEditor
        programId={program.id}
        initial={theme}
        logoUrl={logoUrl}
        action={saveTheme}
        logoAction={uploadLogo}
      />
    </>
  );
}
