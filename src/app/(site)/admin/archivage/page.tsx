import Link from "next/link";
import { z } from "zod";
import { NOTICE } from "@/components/espace/TournamentFlash";
import { Button } from "@/components/ui/Button";
import { Field, Select } from "@/components/ui/Field";
import { requireArchitect } from "@/lib/auth/session";
import { createServerSupabase } from "@/lib/supabase/server";
import { autoArchiveDate } from "@/lib/tournaments/archive";
import { archiveTournaments } from "./actions";
import { ArchiveAll } from "./ArchiveAll";
import { SectionTitle } from "@/components/ui/SectionTitle";

const itemSchema = z.object({
  tournamentId: z.string(),
  name: z.string(),
  committee: z.string(),
  endsOn: z.string(),
  dueOn: z.string(),
});

const uuid = z.string().uuid();
const filter = (v: string | undefined) => (uuid.safeParse(v).success ? (v as string) : null);

const day = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "UTC" });
const dateLabel = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? "—" : day.format(d);
};

/**
 * « Archivage suspendu » (module 6c, spec § 6.2) : tournois terminés dont l'échéance d'archivage est
 * passée mais dont l'archivage automatique est suspendu (qualification nationale à confirmer) ;
 * filtres comité et saison ; « Archiver tous ces tournois » n'archive que la liste affichée.
 */
export default async function ArchivagePage({
  searchParams,
}: {
  searchParams: Promise<{ comite?: string; saison?: string }>;
}) {
  await requireArchitect();
  const sp = await searchParams;
  const committeeId = filter(sp.comite);
  const seasonId = filter(sp.saison);
  const supabase = await createServerSupabase();
  const [committeesRes, seasonsRes, listRes] = await Promise.all([
    supabase.from("committees").select("id, code, name"),
    supabase.from("seasons").select("id, label").order("starts_on", { ascending: false }),
    supabase.rpc("archive_suspended_list", { p_committee_id: committeeId, p_season_id: seasonId }),
  ]);
  if (committeesRes.error) console.error("committees", committeesRes.error.message);
  if (seasonsRes.error) console.error("seasons", seasonsRes.error.message);
  if (listRes.error) console.error("archive_suspended_list", listRes.error.message);
  const committees = ((committeesRes.data ?? []) as { id: string; code: string; name: string }[]).sort((a, b) =>
    a.code.localeCompare(b.code, "fr", { numeric: true }),
  );
  const seasons = (seasonsRes.data ?? []) as { id: string; label: string }[];
  const parsed = listRes.error ? null : z.array(itemSchema).safeParse(listRes.data);
  const items = parsed?.success ? parsed.data : null;

  return (
    <>
      <SectionTitle as="h1">Archivage suspendu</SectionTitle>
      <p className="max-w-3xl text-sm">
        Tournois terminés depuis plus de 30 jours dont l&apos;archivage automatique attend la confirmation d&apos;une
        qualification nationale.
      </p>
      <form className="panel flex flex-col gap-3 p-5 sm:flex-row sm:flex-wrap sm:items-end">
        <Field label="Comité">
          <Select name="comite" defaultValue={committeeId ?? ""}>
            <option value="">Tous les comités</option>
            {committees.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} – {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Saison">
          <Select name="saison" defaultValue={seasonId ?? ""}>
            <option value="">Toutes les saisons</option>
            {seasons.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </Select>
        </Field>
        <Button variant="secondary" className="self-start sm:self-auto">
          Filtrer
        </Button>
      </form>

      {items === null ? (
        <p role="alert" className={NOTICE.alert}>
          La liste ne peut pas être chargée pour le moment. Réessayez plus tard.
        </p>
      ) : items.length === 0 ? (
        <p className="panel p-4 text-sm">Aucun tournoi en attente d&apos;archivage.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((i) => (
            <li key={i.tournamentId} className="panel flex min-w-0 flex-col gap-1 p-4">
              <Link
                href={`/espace/tournois/${i.tournamentId}/resultats`}
                className="self-start font-heading text-2xl leading-tight tracking-wide break-words underline decoration-secondary decoration-4 underline-offset-4"
              >
                {i.name}
              </Link>
              <p className="text-sm break-words">
                {i.committee} · Fin le {dateLabel(i.endsOn)} · Archivage automatique suspendu depuis le{" "}
                {autoArchiveDate(i.dueOn) ?? "—"}
              </p>
            </li>
          ))}
        </ul>
      )}
      {items && <ArchiveAll ids={items.map((i) => i.tournamentId)} archiveTournaments={archiveTournaments} />}
    </>
  );
}
