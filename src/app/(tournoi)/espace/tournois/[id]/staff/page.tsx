import { cookies } from "next/headers";
import { RevealedToken } from "./RevealedToken";
import { StaffLinkReveal } from "./StaffLinkReveal";
import { StaffRoleSelect } from "@/components/espace/StaffRoleSelect";
import { TournamentFlash } from "@/components/espace/TournamentFlash";
import { NOTICE } from "@/components/ui/Notice";
import { Button } from "@/components/ui/Button";
import { checkClass, Field, TextInput } from "@/components/ui/Field";
import { SectionTitle } from "@/components/ui/SectionTitle";
import { appBaseUrl } from "@/lib/app-url";
import { qrSvg } from "@/lib/qr";
import { createServerSupabase } from "@/lib/supabase/server";
import { requireTournamentManager } from "@/lib/tournaments/access";
import { tournamentErrorMessage } from "@/lib/tournaments/errors";
import {
  REVEAL_COOKIE,
  STAFF_LINK_KEY_MISSING,
  STAFF_ROLE_LABELS,
  staffAccessUrl,
  type StaffRole,
} from "@/lib/tournaments/staff";
import { createStaffAccess, revokeStaffAccess } from "./actions";

type TokenRow = {
  id: string;
  label: string;
  staff_role: StaffRole;
  workshop_ids: string[];
  expires_at: string;
  revoked_at: string | null;
  has_ciphertext: boolean;
};

const dateTime = new Intl.DateTimeFormat("fr-FR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "Europe/Paris",
});

export default async function StaffPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ erreur?: string; ok?: string }>;
}) {
  const { id } = await params;
  const { erreur, ok } = await searchParams;
  const { tournament: t } = await requireTournamentManager(id);

  const supabase = await createServerSupabase();
  const [tokensRes, workshopsRes] = await Promise.all([
    supabase
      .from("staff_tokens")
      .select("id, label, staff_role, workshop_ids, expires_at, revoked_at, has_ciphertext")
      .eq("tournament_id", id)
      .order("created_at", { ascending: false }),
    supabase.from("workshops").select("id, label").eq("tournament_id", id).order("sort_order"),
  ]);
  const tokens = (tokensRes.data ?? []) as TokenRow[];
  const grantsRes =
    tokens.length > 0
      ? await supabase
          .from("staff_grants")
          .select("token_id, display_name")
          .in(
            "token_id",
            tokens.map((k) => k.id),
          )
          .order("created_at")
      : { data: [], error: null };
  const loadFailed = Boolean(tokensRes.error || grantsRes.error);
  const workshops = (workshopsRes.data ?? []) as { id: string; label: string }[];
  const workshopLabel = new Map(workshops.map((w) => [w.id, w.label]));
  const namesByToken = new Map<string, string[]>();
  for (const g of (grantsRes.data ?? []) as { token_id: string; display_name: string }[]) {
    namesByToken.set(g.token_id, [...(namesByToken.get(g.token_id) ?? []), g.display_name]);
  }

  // Jeton en clair : lu une seule fois depuis le cookie d'affichage (supprimé côté client par RevealedToken).
  let reveal: { link: string; svg: string; redisplayable: boolean } | null = null;
  const raw = (await cookies()).get(REVEAL_COOKIE)?.value;
  const base = appBaseUrl(process.env);
  if (raw && base) {
    const [tokenId, token] = raw.split(".");
    const created = tokens.find((k) => k.id === tokenId && !k.revoked_at);
    if (created && token) {
      const link = staffAccessUrl(base, token);
      reveal = { link, svg: await qrSvg(link), redisplayable: created.has_ciphertext };
    }
  }

  const now = new Date();
  return (
    <>
      <TournamentFlash erreur={erreur} ok={ok} />
      <RevealedToken
        tournamentId={t.id}
        link={reveal?.link ?? null}
        svg={reveal?.svg ?? null}
        redisplayable={reveal?.redisplayable ?? false}
      />

      <section className="panel flex flex-col gap-4 p-5">
        <SectionTitle>Créer un accès staff</SectionTitle>
        <p className="text-sm text-muted">
          Un lien ou un QR code donne accès, sans compte, à l&apos;écran du staff. Par défaut, l&apos;accès expire à la
          fin du dernier jour du tournoi (23h59, heure de Paris).
        </p>
        <form action={createStaffAccess} className="flex flex-col gap-4">
          <input type="hidden" name="id" value={t.id} />
          <Field label="Libellé (ex. « Accueil samedi »)">
            <TextInput name="label" required maxLength={80} />
          </Field>
          <StaffRoleSelect />
          {workshops.length > 0 && (
            <fieldset className="flex flex-col text-sm">
              <legend className="mb-1 font-heading text-lg leading-tight tracking-wide">
                Ateliers concernés (aucun = tous)
              </legend>
              <div className="grid gap-x-4 sm:grid-cols-2">
                {workshops.map((w) => (
                  <label key={w.id} className="flex min-h-11 items-center gap-3">
                    <input type="checkbox" name="workshopIds" value={w.id} className={checkClass} />
                    {w.label}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <Field label="Expiration (heure de Paris)" hint="Laisser vide : fin du dernier jour du tournoi, 23h59.">
            <TextInput type="datetime-local" name="expiresAt" />
          </Field>
          <Button className="w-fit">Créer l&apos;accès</Button>
        </form>
      </section>

      <section className="panel flex flex-col gap-4 p-5">
        <SectionTitle>Accès ({tokens.length})</SectionTitle>
        {loadFailed ? (
          <p role="alert" className={NOTICE.alert}>
            {tournamentErrorMessage("")}
          </p>
        ) : tokens.length === 0 ? (
          <p role="status" className="border-2 border-dashed border-primary bg-background px-4 py-3 text-sm">
            Aucun accès staff pour le moment.
          </p>
        ) : (
          <ul className="grid gap-4 lg:grid-cols-2">
            {tokens.map((k) => {
              const names = namesByToken.get(k.id) ?? [];
              const expired = new Date(k.expires_at) <= now;
              const state = k.revoked_at ? "Révoqué" : expired ? "Expiré" : "Actif";
              const scope = k.workshop_ids.map((w) => workshopLabel.get(w) ?? "Atelier supprimé");
              return (
                <li
                  key={k.id}
                  className={`flex min-w-0 flex-col items-start gap-2 border-2 border-l-8 border-primary bg-background p-3 ${state === "Actif" ? "border-l-secondary" : ""}`}
                >
                  <div className="flex w-full flex-wrap items-center justify-between gap-2">
                    <p className="min-w-0 font-heading text-2xl leading-none tracking-wide break-words">{k.label}</p>
                    <span
                      className={`tag-tilt border-2 border-primary px-2 pt-1 pb-0.5 font-heading text-lg leading-none ${state === "Actif" ? "bg-secondary text-on-secondary" : "bg-background text-text"}`}
                    >
                      {state}
                    </span>
                  </div>
                  <p className="text-sm text-muted">
                    {STAFF_ROLE_LABELS[k.staff_role]} · expire le {dateTime.format(new Date(k.expires_at))}
                    {scope.length > 0 ? ` · ateliers : ${scope.join(", ")}` : ""}
                  </p>
                  <p className="text-sm">
                    {names.length} personne{names.length > 1 ? "s" : ""} connectée{names.length > 1 ? "s" : ""}
                    {names.length > 0 ? ` : ${names.join(", ")}` : ""}
                  </p>
                  {state === "Actif" &&
                    (k.has_ciphertext ? (
                      <StaffLinkReveal tournamentId={t.id} tokenId={k.id} label={k.label} />
                    ) : (
                      <p className="text-sm text-muted">{STAFF_LINK_KEY_MISSING}</p>
                    ))}
                  {state === "Actif" && (
                    <form action={revokeStaffAccess}>
                      <input type="hidden" name="id" value={t.id} />
                      <input type="hidden" name="tokenId" value={k.id} />
                      <Button variant="danger">Révoquer « {k.label} »</Button>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}
