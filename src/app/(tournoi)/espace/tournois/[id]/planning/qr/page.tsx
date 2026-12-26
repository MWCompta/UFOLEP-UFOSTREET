import Link from "next/link";
import { NOTICE } from "@/components/espace/TournamentFlash";
import { QrBoard, type QrItem } from "@/components/schedule/QrBoard";
import { SectionTitle } from "@/components/ui/SectionTitle";
import { appBaseUrl } from "@/lib/app-url";
import { publicTeamPath, publicWorkshopPath } from "@/lib/pdf/common";
import { publishedScheduleSchema } from "@/lib/schedule/published";
import { versionLabel, workshopsWithSheet } from "@/lib/schedule/views";
import { createServerSupabase } from "@/lib/supabase/server";
import { requireTournamentManager } from "@/lib/tournaments/access";

export const metadata = { title: "Planche de QR" };

/**
 * Planche de QR imprimable (chargé seulement) : une vignette par équipe et par
 * atelier de la version publiée. Le serveur lit l'instantané ; les QR sont
 * générés dans le navigateur (limite de calcul des pages serveur).
 */
export default async function QrBoardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { tournament } = await requireTournamentManager(id);
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc("staff_schedule", { p_tournament_id: tournament.id });
  const parsed = data == null ? null : publishedScheduleSchema.safeParse(data);
  const base = appBaseUrl(process.env);

  const back = (
    <Link
      href={`/espace/tournois/${tournament.id}/planning`}
      className="w-fit text-sm font-semibold underline print:hidden"
    >
      Retour au planning (autres documents PDF : feuilles d&apos;équipe, fiches d&apos;atelier)
    </Link>
  );

  if (error || (parsed && !parsed.success)) {
    return (
      <>
        {back}
        <p role="alert" className={NOTICE.alert}>
          Le planning n&apos;a pas pu être chargé. Rechargez la page.
        </p>
      </>
    );
  }
  if (!parsed) {
    return (
      <>
        {back}
        <p role="status" className={NOTICE.info}>
          Planning pas encore publié.
        </p>
      </>
    );
  }
  if (!base) {
    return (
      <>
        {back}
        <p role="alert" className={NOTICE.alert}>
          APP_URL n&apos;est pas configurée : impossible de construire les adresses des QR.
        </p>
      </>
    );
  }

  const s = parsed.data.snapshot;
  const items: QrItem[] = [
    ...s.teams
      .filter((t): t is typeof t & { number: number } => t.number !== null)
      .sort((a, b) => a.number - b.number)
      .map((t) => ({
        key: `e${t.number}`,
        title: `Équipe n° ${t.number} ${t.name}`,
        subtitle: s.categories.find((c) => c.id === t.categoryId)?.label ?? "",
        url: `${base}${publicTeamPath(tournament.slug, t.number)}`,
      })),
    ...workshopsWithSheet(s).map((w) => ({
      key: `a${w.id}`,
      title: `Atelier ${w.label}`,
      subtitle: w.locationLabel,
      url: `${base}${publicWorkshopPath(tournament.slug, w.id)}`,
    })),
  ];

  return (
    <>
      {back}
      <SectionTitle className="print:hidden">Planche de QR</SectionTitle>
      <p className="hidden text-sm print:block">
        {tournament.name} · {versionLabel(parsed.data.version, parsed.data.publishedAt)}
      </p>
      <p className="text-sm print:hidden">
        Version {parsed.data.version} du planning : {items.length} vignette{items.length > 1 ? "s" : ""}. Imprimez, puis
        découpez.
      </p>
      <QrBoard items={items} />
    </>
  );
}
