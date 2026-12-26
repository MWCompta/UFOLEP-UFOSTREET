"use client";

import Link from "next/link";
import { unstable_rethrow, useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { createTournament, type CreateTournamentResult } from "@/app/(site)/espace/tournois/actions";
import { EVENT_TYPE_OPTIONS } from "@/app/(site)/espace/tournois/event-types";
import { savePoster, saveStructure, type VisualsResult } from "@/app/(tournoi)/espace/tournois/[id]/visuals-actions";
import { NATIONAL_QUALIFIER_HINT, NATIONAL_QUALIFIER_QUESTION } from "@/components/espace/NationalQualifierField";
import { TournamentPreviewCard } from "@/components/espace/TournamentPreviewCard";
import { Button } from "@/components/ui/Button";
import { CHOICE_FORCED_CHECKED, CHOICE_INPUT, Field, Select, TextArea, TextInput, YesNo } from "@/components/ui/Field";
import { DropZone, type DropZoneMessage } from "@/components/visuals/DropZone";
import { prepareAndUpload, prepareErrorMessage, removeUploaded } from "@/components/visuals/VisualsEditor";
import { checkVisualInput } from "@/lib/visuals/prepare";

export type CommitteeOption = { id: string; code: string; name: string };

/** Fichier choisi avant la création (envoyé une fois le tournoi créé) et son aperçu local. */
type Picked = { file: File; url: string };

const CREATE_FAILED = "La création a échoué, réessayez.";
const READY = "Fichier prêt : il sera envoyé à la création du tournoi.";

/** Révoque l'URL locale de l'aperçu quand le fichier change ou que le formulaire disparaît. */
function useRevokeOnChange(picked: Picked | null) {
  useEffect(() => {
    if (!picked) return;
    return () => URL.revokeObjectURL(picked.url);
  }, [picked]);
}

function Block({ n, title, note, children }: { n: string; title: string; note?: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="panel flex gap-4 p-5 sm:gap-6 sm:px-7 sm:py-6">
      <span
        aria-hidden="true"
        className="font-heading text-5xl leading-[0.8] text-transparent [-webkit-text-stroke:1.5px_var(--color-primary)] sm:text-6xl"
      >
        {n}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <h2 id={id} className="font-heading text-3xl leading-none font-normal sm:text-4xl">
          {title}
          {note && <span className="ml-2 align-middle font-sans text-sm tracking-normal text-muted">{note}</span>}
        </h2>
        {children}
      </div>
    </section>
  );
}

const CHOICE =
  "flex h-full min-h-14 cursor-pointer items-center justify-center border-2 border-primary bg-background px-2.5 pt-3 pb-2 text-center font-heading text-lg leading-none tracking-wide text-text " +
  "peer-checked:bg-secondary peer-checked:text-on-secondary peer-checked:shadow-[3px_3px_0_var(--color-primary)] " +
  "peer-focus-visible:outline-4 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent " +
  CHOICE_FORCED_CHECKED;

function EventTypeChoice() {
  const id = useId();
  return (
    <div className="flex flex-col gap-2 text-sm">
      <span id={id} className="font-heading text-lg leading-tight tracking-wide">
        Type d&apos;événement
      </span>
      <div role="radiogroup" aria-labelledby={id} className="grid grid-cols-1 gap-2.5 min-[420px]:grid-cols-2 md:grid-cols-4">
        {EVENT_TYPE_OPTIONS.map(([value, label]) => (
          <label key={value} className="relative">
            <input type="radio" name="eventType" value={value} defaultChecked={value === "rdv"} className={CHOICE_INPUT} />
            <span className={CHOICE}>{label}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

/**
 * Envoie et enregistre les visuels du tournoi créé ; false si l'un d'eux a échoué. Un fichier envoyé
 * mais non enregistré est effacé ; une redirection de Next (session expirée) est relancée.
 */
export async function sendVisuals(
  id: string,
  { logo, poster, structureName }: { logo: File | null; poster: File | null; structureName: string },
): Promise<boolean> {
  const save = async (work: () => Promise<VisualsResult>, uploaded: string[] = []): Promise<boolean> => {
    try {
      const result = await work();
      if (!result.ok) await removeUploaded(uploaded);
      return result.ok;
    } catch (e) {
      await removeUploaded(uploaded);
      unstable_rethrow(e);
      return false;
    }
  };
  let ok = true;
  const trimmedName = structureName.trim() || null;
  if (logo) {
    const prepared = await prepareAndUpload(id, "logo", logo);
    if ("error" in prepared) {
      ok = false;
      if (trimmedName) await save(() => saveStructure(id, { logoPath: null, name: trimmedName }));
    } else if (!(await save(() => saveStructure(id, { logoPath: prepared.imagePath, name: trimmedName }), [prepared.imagePath]))) {
      ok = false;
    }
  } else if (trimmedName) {
    ok = await save(() => saveStructure(id, { logoPath: null, name: trimmedName }));
  }
  if (poster) {
    const prepared = await prepareAndUpload(id, "poster", poster);
    if ("error" in prepared) ok = false;
    else if (
      !(await save(() => savePoster(id, prepared), [prepared.imagePath, ...(prepared.pdfPath ? [prepared.pdfPath] : [])]))
    ) {
      ok = false;
    }
  }
  return ok;
}

/**
 * Création d'un tournoi en 4 blocs (événement, dates et lieu, visuels, finale nationale) avec l'aperçu
 * de sa carte. Les visuels restent dans le navigateur jusqu'à la création, puis sont préparés, envoyés
 * et enregistrés ; s'ils échouent, le tournoi reste créé et l'onglet Infos le signale (`?visuels=echec`).
 */
export function CreateTournamentForm({ committees }: { committees: CommitteeOption[] }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [startsOn, setStartsOn] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const [location, setLocation] = useState("");
  const [structureName, setStructureName] = useState("");
  const [logo, setLogo] = useState<Picked | null>(null);
  const [poster, setPoster] = useState<Picked | null>(null);
  const [logoMessage, setLogoMessage] = useState<DropZoneMessage>(null);
  const [posterMessage, setPosterMessage] = useState<DropZoneMessage>(null);
  const [posterPreparing, setPosterPreparing] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [status, setStatus] = useState("");
  const [pending, startTransition] = useTransition();
  const posterToken = useRef(0);
  const errorBox = useRef<HTMLDivElement>(null);
  useRevokeOnChange(logo);
  useRevokeOnChange(poster);

  useEffect(() => {
    if (errors.length > 0) errorBox.current?.focus();
  }, [errors]);

  const pickLogo = (file: File) => {
    const check = checkVisualInput(file, "logo");
    if (!check.ok) {
      setLogoMessage({ ok: false, text: check.message });
      return;
    }
    setLogo({ file, url: URL.createObjectURL(file) });
    setLogoMessage({ ok: true, text: READY });
  };

  const pickPoster = async (file: File) => {
    const token = ++posterToken.current;
    const check = checkVisualInput(file, "poster");
    if (!check.ok) {
      setPosterMessage({ ok: false, text: check.message });
      return;
    }
    if (check.source === "image") {
      setPoster({ file, url: URL.createObjectURL(file) });
      setPosterMessage({ ok: true, text: READY });
      return;
    }
    // PDF : la page 1 est rendue pour l'aperçu (et un PDF illisible est signalé tout de suite).
    setPosterPreparing(true);
    setPosterMessage({ ok: true, text: "Préparation de l'aperçu…" });
    try {
      const { renderPdfFirstPage } = await import("@/lib/visuals/pdf-poster");
      const image = await renderPdfFirstPage(file);
      if (token !== posterToken.current) return;
      setPoster({ file, url: URL.createObjectURL(image) });
      setPosterMessage({ ok: true, text: READY });
    } catch (e) {
      if (token !== posterToken.current) return;
      setPosterMessage({ ok: false, text: prepareErrorMessage(e) });
    } finally {
      if (token === posterToken.current) setPosterPreparing(false);
    }
  };

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    setErrors([]);
    setStatus("Création du tournoi…");
    startTransition(async () => {
      let result: CreateTournamentResult;
      try {
        result = await createTournament(data);
      } catch (e) {
        unstable_rethrow(e);
        result = { ok: false, errors: [CREATE_FAILED] };
      }
      if (!result.ok) {
        setStatus("");
        setErrors(result.errors);
        return;
      }
      const hasVisuals = logo !== null || poster !== null || structureName.trim() !== "";
      if (hasVisuals) setStatus("Tournoi créé : envoi des visuels…");
      const visualsOk = hasVisuals
        ? await sendVisuals(result.id, { logo: logo?.file ?? null, poster: poster?.file ?? null, structureName })
        : true;
      router.push(`/espace/tournois/${result.id}/infos${visualsOk ? "" : "?visuels=echec"}`);
    });
  };

  const busy = pending || posterPreparing;

  return (
    <div className="flex flex-col gap-8 lg:flex-row lg:items-start lg:gap-10">
      <form onSubmit={onSubmit} className="flex min-w-0 flex-1 flex-col gap-7">
        {errors.length > 0 && (
          <div ref={errorBox} tabIndex={-1} role="alert" className="border-2 border-accent bg-background p-4 text-sm">
            <p className="font-semibold">Le tournoi n&apos;a pas été créé :</p>
            <ul className="mt-1 list-disc pl-5">
              {errors.map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          </div>
        )}

        <Block n="01" title="L'événement">
          {committees.length === 1 ? (
            <input type="hidden" name="committeeId" value={committees[0].id} />
          ) : (
            <Field label="Comité">
              <Select name="committeeId" required defaultValue="">
                <option value="" disabled>
                  Choisir un comité
                </option>
                {committees.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} – {c.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Field label="Nom du tournoi">
            <TextInput name="name" required minLength={3} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <EventTypeChoice />
          <Field label="Description" hint="Facultatif.">
            <TextArea
              name="description"
              rows={3}
              maxLength={2000}
              placeholder="Ce que les jeunes vont vivre : sports, défis, goûter…"
            />
          </Field>
        </Block>

        <Block n="02" title="Dates et lieu">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Début">
              <TextInput type="date" name="startsOn" required value={startsOn} onChange={(e) => setStartsOn(e.target.value)} />
            </Field>
            <Field label="Fin">
              <TextInput type="date" name="endsOn" required value={endsOn} onChange={(e) => setEndsOn(e.target.value)} />
            </Field>
          </div>
          <Field label="Lieu">
            <TextInput name="location" maxLength={200} value={location} onChange={(e) => setLocation(e.target.value)} />
          </Field>
        </Block>

        <Block n="03" title="Visuels" note="facultatifs, modifiables plus tard">
          <div className="grid gap-5 sm:grid-cols-2">
            <DropZone
              label="Logo de la structure organisatrice"
              hint="PNG, JPEG ou WebP"
              accept="image/png,image/jpeg,image/webp"
              previewUrl={logo?.url ?? null}
              previewAlt={structureName.trim() || "Structure organisatrice"}
              emptyText="Aucun logo."
              pending={pending}
              readOnly={false}
              message={logoMessage}
              onFile={pickLogo}
              onRemove={() => {
                setLogo(null);
                setLogoMessage({ ok: true, text: "Logo retiré." });
              }}
            />
            <DropZone
              label="Affiche de l'événement"
              hint="image ou PDF (10 Mo max)"
              accept="image/png,image/jpeg,image/webp,application/pdf"
              previewUrl={poster?.url ?? null}
              previewAlt="Affiche du tournoi"
              emptyText="Aucune affiche."
              pending={busy}
              readOnly={false}
              message={posterMessage}
              onFile={(file) => void pickPoster(file)}
              onRemove={() => {
                posterToken.current++;
                setPoster(null);
                setPosterMessage({ ok: true, text: "Affiche retirée." });
              }}
              extra={
                <span className="text-xs text-muted">Affichée dans la liste des tournois et en grand sur la page du tournoi.</span>
              }
            />
          </div>
          <Field label="Nom de la structure" hint="Texte alternatif du logo, 120 caractères maximum, facultatif.">
            <TextInput maxLength={120} value={structureName} onChange={(e) => setStructureName(e.target.value)} />
          </Field>
        </Block>

        <Block n="04" title="Finale nationale">
          <YesNo name="nationalQualifier" label={NATIONAL_QUALIFIER_QUESTION} hint={NATIONAL_QUALIFIER_HINT} required />
        </Block>

        <div className="flex flex-wrap items-center gap-4">
          <Button size="lg" disabled={busy}>
            Créer le tournoi
          </Button>
          <Link href="/espace/tournois" className="font-semibold underline">
            Annuler
          </Link>
          <p role="status" aria-live="polite" className="text-sm">
            {status}
          </p>
        </div>
      </form>

      <aside className="flex w-full flex-col gap-3.5 lg:sticky lg:top-5 lg:w-90 lg:shrink-0">
        <h2 className="font-heading text-2xl leading-none font-normal">Aperçu dans la liste</h2>
        <TournamentPreviewCard
          name={name}
          startsOn={startsOn}
          endsOn={endsOn}
          location={location}
          posterUrl={poster?.url ?? null}
        />
        <p className="text-sm text-muted">L&apos;aperçu se met à jour en direct. Avec une affiche, elle remplace le visuel noir.</p>
      </aside>
    </div>
  );
}
