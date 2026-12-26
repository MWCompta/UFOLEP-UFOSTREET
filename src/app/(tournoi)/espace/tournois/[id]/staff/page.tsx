import { cookies } from "next/headers";
import { RevealedToken } from "./RevealedToken";
import { StaffLinkReveal } from "./StaffLinkReveal";
import { StaffRoleSelect } from "@/components/espace/StaffRoleSelect";
import { TournamentFlash } from "@/components/espace/TournamentFlash";
import { Button } from "@/components/ui/Button";
import { Field, TextInput } from "@/components/ui/Field";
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
          .in("token_id", tokens.map((k) => k.id))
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

      <section className="flex flex-col gap-3">
        <h2 className="font-heading text-xl">Créer un accès staff</h2>
        <p className="text-sm text-muted">
          Un lien ou un QR code donne accès, sans compte, à l&apos;écran du staff. Par défaut, l&apos;accès expire à la
          fin du dernier jour du tournoi (23h59, heure de Paris).
        </p>
        <form action={createStaffAccess} className="flex flex-col gap-3 rounded border border-muted bg-surface p-3">
          <input type="hidden" name="id" value={t.id} />
          <Field label="Libellé (ex. « Accueil samedi »)">
            <TextInput name="label" required maxLength={80} />
          </Field>
          <StaffRoleSelect />
          {workshops.length > 0 && (
            <fieldset className="flex flex-col gap-1 text-sm">
              <legend>Ateliers concernés (aucun = tous)</legend>
              {workshops.map((w) => (
                <label key={w.id} className="flex items-center gap-2">
                  <input type="checkbox" name="workshopIds" value={w.id} />
                  {w.label}
                </label>
              ))}
            </fieldset>
          )}
          <Field label="Expiration (heure de Paris)" hint="Laisser vide : fin du dernier jour du tournoi, 23h59.">
            <TextInput type="datetime-local" name="expiresAt" />
          </Field>
          <Button className="w-fit">Créer l&apos;accès</Button>
        </form>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-heading text-xl">Accès ({tokens.length})</h2>
        {loadFailed ? (
          <p role="alert" className="rounded border border-primary bg-surface p-3 text-sm">
            {tournamentErrorMessage("")}
          </p>
        ) : tokens.length === 0 ? (
          <p role="status" className="rounded border border-muted bg-surface p-3 text-sm">
            Aucun accès staff pour le moment.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {tokens.map((k) => {
              const names = namesByToken.get(k.id) ?? [];
              const expired = new Date(k.expires_at) <= now;
              const state = k.revoked_at ? "Révoqué" : expired ? "Expiré" : "Actif";
              const scope = k.workshop_ids.map((w) => workshopLabel.get(w) ?? "Atelier supprimé");
              return (
                <li key={k.id} className="flex flex-col gap-1 rounded border border-muted bg-surface p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold">{k.label}</p>
                    <span className="rounded border border-primary px-2 py-0.5 text-sm text-primary">{state}</span>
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
