import Link from "next/link";
import { ExcelImport } from "@/components/registration/ExcelImport";
import { ExcelTemplateButton } from "@/components/registration/ExcelTemplateButton";
import { createServerSupabase } from "@/lib/supabase/server";
import { requireTournamentManager } from "@/lib/tournaments/access";

export default async function ImportTeamsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { tournament: t } = await requireTournamentManager(id);

  const supabase = await createServerSupabase();
  const { data } = await supabase
    .from("tournament_categories")
    .select("id, label")
    .eq("tournament_id", id)
    .order("sort_order");
  const categories = (data ?? []).map((c) => ({ id: c.id as string, label: c.label as string }));
  const open = !["draft", "finished", "archived"].includes(t.status);

  return (
    <>
      <Link href={`/espace/tournois/${t.id}/equipes`} className="text-sm text-primary underline">
        Retour aux équipes
      </Link>
      <h2 className="font-heading text-xl">Importer des équipes (Excel)</h2>
      <p className="text-sm text-muted">
        1. Téléchargez le modèle vierge. 2. Remplissez-le (une ligne par joueur·se). 3. Chargez-le ici : le fichier est lu
        dans votre navigateur, vérifié, puis les équipes sont créées d&apos;un seul bloc (confirmées) ou pas du tout.
        Importer deux fois le même fichier ne crée pas de doublon.
      </p>
      {categories.length === 0 || !t.settingsValid ? (
        <p role="status" className="rounded border border-muted bg-surface p-3 text-sm">
          Définissez d&apos;abord les catégories et les réglages d&apos;inscription du tournoi.
        </p>
      ) : !open ? (
        <p role="status" className="rounded border border-muted bg-surface p-3 text-sm">
          L&apos;import n&apos;est pas possible pour un tournoi en brouillon, terminé ou archivé.
        </p>
      ) : (
        <>
          <ExcelTemplateButton categoryLabels={categories.map((c) => c.label)} />
          <ExcelImport tournamentId={t.id} categories={categories} />
        </>
      )}
    </>
  );
}
