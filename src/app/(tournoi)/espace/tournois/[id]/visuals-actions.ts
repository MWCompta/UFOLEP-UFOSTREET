"use server";

import { revalidatePath } from "next/cache";
import { rpcErrorCode } from "@/lib/access-requests/errors";
import { createServerSupabase } from "@/lib/supabase/server";
import { requireTournamentManager, type TournamentRow } from "@/lib/tournaments/access";
import { tournamentErrorMessage } from "@/lib/tournaments/errors";

export type VisualsResult = { ok: true } | { ok: false; message: string };

const GENERIC = "Enregistrement impossible, réessayez.";
const STRUCTURE_NAME_MAX = 120;

type DbError = { code?: string; message?: string } | null;

function fail(error: DbError): VisualsResult {
  const code = rpcErrorCode(error);
  if (code) return { ok: false, message: tournamentErrorMessage(code) };
  if (error?.code === "42501") return { ok: false, message: tournamentErrorMessage("FORBIDDEN") };
  return { ok: false, message: GENERIC };
}

const invalidPath = (): VisualsResult => ({ ok: false, message: tournamentErrorMessage("INVALID_PATH") });

/** Chemin nul, ou objet du dossier du tournoi (la base vérifie aussi). */
function inFolder(tournamentId: string, path: string | null): boolean {
  if (path === null) return true;
  return path.startsWith(`${tournamentId}/`) && path.length > tournamentId.length + 1 && !path.includes("..");
}

/** Efface les anciens fichiers du dossier du tournoi qui ne sont plus utilisés (best-effort). */
async function removeOld(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  tournamentId: string,
  previous: (string | null)[],
  kept: (string | null)[],
) {
  const old = previous.filter(
    (p): p is string => p !== null && !kept.includes(p) && p.startsWith(`${tournamentId}/`),
  );
  if (old.length === 0) return;
  const { error } = await supabase.storage.from("tournament-assets").remove(old);
  if (error) console.error("Impossible de supprimer d'anciens visuels", old, error);
}

/** Pages où apparaissent logo et affiche : pages publiques du tournoi, accueil, espace du chargé. */
function refresh(tournament: TournamentRow) {
  revalidatePath(`/t/${tournament.slug}`, "layout");
  revalidatePath("/");
  revalidatePath("/espace/tournois", "layout");
}

/** Logo (chemin déjà envoyé dans le bucket, ou null) et nom de la structure organisatrice. */
export async function saveStructure(
  tournamentId: string,
  input: { logoPath: string | null; name: string | null },
): Promise<VisualsResult> {
  const { tournament } = await requireTournamentManager(tournamentId);
  if (!inFolder(tournament.id, input.logoPath)) return invalidPath();
  const name = input.name?.trim() || null;
  if (name && name.length > STRUCTURE_NAME_MAX) {
    return { ok: false, message: `Le nom de la structure ne doit pas dépasser ${STRUCTURE_NAME_MAX} caractères.` };
  }

  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc("set_tournament_structure", {
    p_tournament_id: tournament.id,
    p_logo_path: input.logoPath,
    p_name: name,
  });
  if (error) return fail(error);
  await removeOld(supabase, tournament.id, [tournament.structureLogoPath], [input.logoPath]);
  refresh(tournament);
  return { ok: true };
}

/** Affiche : image (obligatoire si un PDF est donné) et PDF d'origine facultatif, ou les deux à null. */
export async function savePoster(
  tournamentId: string,
  input: { imagePath: string | null; pdfPath: string | null },
): Promise<VisualsResult> {
  const { tournament } = await requireTournamentManager(tournamentId);
  if (!inFolder(tournament.id, input.imagePath) || !inFolder(tournament.id, input.pdfPath)) return invalidPath();
  // Un PDF sans image viole une contrainte de la base : jamais envoyé.
  if (input.pdfPath && !input.imagePath) return { ok: false, message: GENERIC };

  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc("set_tournament_poster", {
    p_tournament_id: tournament.id,
    p_image_path: input.imagePath,
    p_pdf_path: input.pdfPath,
  });
  if (error) return fail(error);
  await removeOld(
    supabase,
    tournament.id,
    [tournament.posterImagePath, tournament.posterPdfPath],
    [input.imagePath, input.pdfPath],
  );
  refresh(tournament);
  return { ok: true };
}
