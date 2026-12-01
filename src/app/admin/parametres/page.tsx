import { Button } from "@/components/ui/Button";
import { Field, TextInput } from "@/components/ui/Field";
import { Flash } from "@/components/ui/Flash";
import { requireArchitect } from "@/lib/auth/session";
import { createServerSupabase } from "@/lib/supabase/server";
import { saveSettings } from "./actions";

export default async function ParametresPage({
  searchParams,
}: {
  searchParams: Promise<{ erreur?: string; ok?: string }>;
}) {
  await requireArchitect();
  const { erreur, ok } = await searchParams;
  const supabase = await createServerSupabase();
  const { data } = await supabase
    .from("platform_settings")
    .select("public_refresh_seconds, committee_managers_enabled")
    .eq("id", true)
    .maybeSingle();

  return (
    <>
      <h1 className="font-heading text-3xl">Paramètres</h1>
      <Flash erreur={erreur} ok={ok} />
      <form action={saveSettings} className="flex max-w-md flex-col gap-4">
        <Field label="Rafraîchissement des pages publiques (secondes)" hint="Entre 3 et 120 secondes.">
          <TextInput
            name="publicRefreshSeconds"
            type="number"
            min={3}
            max={120}
            step={1}
            required
            defaultValue={data?.public_refresh_seconds ?? 10}
          />
        </Field>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            name="committeeManagersEnabled"
            defaultChecked={data?.committee_managers_enabled ?? false}
            className="mt-1"
          />
          <span>
            Responsables de comité activés
            <span className="block text-muted">
              Permet aux responsables de comité de valider les demandes de leur comité
            </span>
          </span>
        </label>
        <Button className="self-start">Enregistrer</Button>
      </form>
    </>
  );
}
