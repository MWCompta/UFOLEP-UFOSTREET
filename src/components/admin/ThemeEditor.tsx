"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field, Select, TextInput } from "@/components/ui/Field";
import { CONTACT_FIELD_MAX, THEME_FONTS, type ThemeContact, type ThemeTokens } from "@/domain/theme/tokens";
import { LOGO_MAX_BYTES, LOGO_TYPES } from "@/lib/admin/logo";
import { ThemePreview } from "./ThemePreview";

export type ThemeFormState = { errors: string[]; saved: boolean };

const COLOR_FIELDS: { key: keyof ThemeTokens["colors"]; label: string }[] = [
  { key: "primary", label: "Couleur principale" },
  { key: "onPrimary", label: "Texte sur couleur principale" },
  { key: "secondary", label: "Couleur secondaire" },
  { key: "onSecondary", label: "Texte sur couleur secondaire" },
  { key: "accent", label: "Accent" },
  { key: "background", label: "Fond" },
  { key: "surface", label: "Surfaces" },
  { key: "text", label: "Texte" },
  { key: "muted", label: "Texte discret" },
];

const CONTACT_FIELDS: { key: keyof ThemeContact; label: string; hint?: string }[] = [
  { key: "name", label: "Nom affiché", hint: "Par exemple : UFOLEP Meurthe-et-Moselle." },
  { key: "phone", label: "Téléphone" },
  { key: "instagram", label: "Instagram", hint: "Nom du compte (@ufolep54) ou adresse complète." },
  { key: "facebook", label: "Facebook", hint: "Nom de la page (Ufolep54) ou adresse complète." },
];

const HEX = /^#[0-9a-fA-F]{6}$/;

export function ThemeEditor({
  programId,
  initial,
  logoUrl,
  action,
  logoAction,
}: {
  programId: string;
  initial: ThemeTokens;
  logoUrl: string | null;
  action: (prev: ThemeFormState, formData: FormData) => Promise<ThemeFormState>;
  logoAction: (formData: FormData) => Promise<void>;
}) {
  const [colors, setColors] = useState(initial.colors);
  const [fonts, setFonts] = useState(initial.fonts);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [state, formAction, pending] = useActionState(action, { errors: [], saved: false });

  const preview: ThemeTokens = {
    colors: Object.fromEntries(
      COLOR_FIELDS.map(({ key }) => [key, HEX.test(colors[key]) ? colors[key] : initial.colors[key]]),
    ) as ThemeTokens["colors"],
    fonts,
    logoPath: initial.logoPath,
    heroImages: initial.heroImages,
    contact: initial.contact,
  };

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="flex flex-col gap-6">
        <form action={formAction} className="panel flex flex-col gap-5 p-5">
          <input type="hidden" name="programId" value={programId} />
          <fieldset className="grid gap-3 sm:grid-cols-2">
            <legend className="mb-2 font-heading text-3xl leading-none">Couleurs</legend>
            {COLOR_FIELDS.map(({ key, label }) => (
              <Field key={key} label={label}>
                <span className="flex gap-2">
                  <input
                    type="color"
                    aria-label={`${label} (sélecteur)`}
                    value={HEX.test(colors[key]) ? colors[key] : "#000000"}
                    onChange={(e) => setColors({ ...colors, [key]: e.target.value.toUpperCase() })}
                    className="h-11 w-12 shrink-0 cursor-pointer border-2 border-primary"
                  />
                  <TextInput
                    name={`color.${key}`}
                    value={colors[key]}
                    onChange={(e) => setColors({ ...colors, [key]: e.target.value })}
                    maxLength={7}
                    spellCheck={false}
                    aria-label={`${label} (hexadécimal)`}
                  />
                </span>
              </Field>
            ))}
          </fieldset>
          <fieldset className="grid gap-3 sm:grid-cols-2">
            <legend className="mb-2 font-heading text-3xl leading-none">Polices</legend>
            <Field label="Titres">
              <Select
                name="font.heading"
                value={fonts.heading}
                onChange={(e) => setFonts({ ...fonts, heading: e.target.value as ThemeTokens["fonts"]["heading"] })}
              >
                {THEME_FONTS.map((f) => (
                  <option key={f}>{f}</option>
                ))}
              </Select>
            </Field>
            <Field label="Texte">
              <Select
                name="font.body"
                value={fonts.body}
                onChange={(e) => setFonts({ ...fonts, body: e.target.value as ThemeTokens["fonts"]["body"] })}
              >
                {THEME_FONTS.map((f) => (
                  <option key={f}>{f}</option>
                ))}
              </Select>
            </Field>
          </fieldset>
          <fieldset className="grid gap-3 sm:grid-cols-2">
            <legend className="mb-2 font-heading text-3xl leading-none">Contact du bas de page</legend>
            <p className="text-sm text-muted sm:col-span-2">
              Champs facultatifs ; la colonne « Contact » du bas de page n&apos;apparaît que si l&apos;un d&apos;eux est rempli.
            </p>
            {CONTACT_FIELDS.map(({ key, label, hint }) => (
              <Field key={key} label={label} hint={hint}>
                <TextInput
                  name={`contact.${key}`}
                  defaultValue={initial.contact?.[key] ?? ""}
                  maxLength={CONTACT_FIELD_MAX}
                  type={key === "phone" ? "tel" : "text"}
                />
              </Field>
            ))}
          </fieldset>
          {state.errors.length > 0 && (
            <ul role="alert" className="list-disc border-2 border-l-8 border-accent bg-background py-3 pr-4 pl-9 text-sm font-semibold">
              {state.errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
          {state.saved && state.errors.length === 0 && (
            <p role="status" className="border-2 border-primary bg-secondary px-4 py-3 text-sm font-semibold text-on-secondary">
              Thème enregistré.
            </p>
          )}
          <Button disabled={pending} className="self-start">
            {pending ? "Enregistrement…" : "Enregistrer le thème"}
          </Button>
        </form>

        <form action={logoAction} className="panel flex flex-col gap-3 p-5">
          <input type="hidden" name="programId" value={programId} />
          <Field label="Logo" hint="PNG, JPEG ou WebP, 1 Mo maximum.">
            <TextInput
              type="file"
              name="logo"
              accept={Object.keys(LOGO_TYPES).join(",")}
              required
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file && (!Object.hasOwn(LOGO_TYPES, file.type) || file.size > LOGO_MAX_BYTES)) {
                  setLogoError("Logo invalide : PNG, JPEG ou WebP, 1 Mo maximum.");
                  e.target.value = "";
                } else {
                  setLogoError(null);
                }
              }}
            />
          </Field>
          {logoError && (
            <p role="alert" className="border-2 border-l-8 border-accent bg-background px-4 py-3 text-sm font-semibold">
              {logoError}
            </p>
          )}
          <Button variant="neutral" className="self-start">
            Envoyer le logo
          </Button>
        </form>
      </div>

      <section aria-label="Aperçu en direct" className="flex flex-col gap-3 self-start lg:sticky lg:top-4">
        <h2 className="font-heading text-3xl leading-none">Aperçu en direct</h2>
        <ThemePreview theme={preview} logoUrl={logoUrl} />
      </section>
    </div>
  );
}
