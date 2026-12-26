"use client";

import { useId, useRef, useState, useTransition, type DragEvent, type ReactNode } from "react";
import {
  savePoster,
  saveStructure,
  type VisualsResult,
} from "@/app/(tournoi)/espace/tournois/[id]/visuals-actions";
import { Button } from "@/components/ui/Button";
import { Field, TextInput } from "@/components/ui/Field";
import { createBrowserSupabase } from "@/lib/supabase/browser";
import { visualPath } from "@/lib/visuals/paths";
import { checkVisualInput, posterImageExtension, prepareLogo, preparePosterImage } from "@/lib/visuals/prepare";

const BUCKET = "tournament-assets";

const PREPARE_ERRORS: Record<string, string> = {
  IMAGE_UNREADABLE: "Image illisible : choisissez un autre fichier PNG, JPEG ou WebP.",
  IMAGE_TOO_LARGE: "Image impossible à réduire sous 1 Mo : choisissez une image plus légère.",
  IMAGE_ENCODE_FAILED: "La conversion de l'image a échoué dans ce navigateur, réessayez.",
  CANVAS_UNAVAILABLE: "Votre navigateur ne permet pas de préparer l'image : essayez avec un autre navigateur.",
  PDF_UNREADABLE: "PDF illisible ou protégé par un mot de passe : choisissez un autre PDF, ou une image.",
};
const UPLOAD_FAILED = "Envoi du fichier impossible, réessayez.";
const SAVE_FAILED = "Enregistrement impossible, réessayez.";
const PREPARE_FAILED = "Préparation du fichier impossible, réessayez.";

export type PreparedUpload = { imagePath: string; pdfPath: string | null } | { error: string };

/** Efface des fichiers déjà envoyés (enregistrement refusé ou abandonné) ; best-effort. */
export async function removeUploaded(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  try {
    await createBrowserSupabase().storage.from(BUCKET).remove(paths);
  } catch {
    // Fichier orphelin dans le dossier du tournoi : sans conséquence pour l'affichage.
  }
}

/**
 * Vérifie, prépare (réduction, conversion, rendu de la page 1 d'un PDF) et envoie un visuel dans le
 * dossier du tournoi, depuis le navigateur. Rien n'est enregistré en base ici : l'appelant passe les
 * chemins à `saveStructure` / `savePoster`, et efface les fichiers (`removeUploaded`) si ça échoue.
 */
export async function prepareAndUpload(
  tournamentId: string,
  kind: "logo" | "poster",
  file: File,
): Promise<PreparedUpload> {
  const check = checkVisualInput(file, kind);
  if (!check.ok) return { error: check.message };

  let image: Blob;
  try {
    if (kind === "logo") image = await prepareLogo(file);
    else if (check.source === "pdf") {
      // pdfjs n'est chargé qu'ici, à la demande.
      const { renderPdfFirstPage } = await import("@/lib/visuals/pdf-poster");
      image = await renderPdfFirstPage(file);
    } else image = await preparePosterImage(file);
  } catch (e) {
    const code = e instanceof Error ? e.message : "";
    return { error: Object.hasOwn(PREPARE_ERRORS, code) ? PREPARE_ERRORS[code] : PREPARE_FAILED };
  }

  const now = Date.now();
  const imagePath =
    kind === "logo"
      ? visualPath(tournamentId, "logo", now)
      : visualPath(tournamentId, "poster-image", now, posterImageExtension(image));
  const pdfPath = kind === "poster" && check.source === "pdf" ? visualPath(tournamentId, "poster-pdf", now) : null;

  const bucket = createBrowserSupabase().storage.from(BUCKET);
  try {
    const { error } = await bucket.upload(imagePath, image, { contentType: image.type, upsert: false });
    if (error) return { error: UPLOAD_FAILED };
  } catch {
    return { error: UPLOAD_FAILED };
  }
  if (pdfPath) {
    let failed = true;
    try {
      const { error } = await bucket.upload(pdfPath, file, { contentType: "application/pdf", upsert: false });
      failed = Boolean(error);
    } catch {
      // traité ci-dessous
    }
    if (failed) {
      await removeUploaded([imagePath]);
      return { error: UPLOAD_FAILED };
    }
  }
  return { imagePath, pdfPath };
}

type Message = { ok: boolean; text: string } | null;

function DropZone({
  label,
  hint,
  accept,
  previewUrl,
  previewAlt,
  emptyText,
  pending,
  readOnly,
  message,
  onFile,
  onRemove,
  extra,
}: {
  label: string;
  hint: string;
  accept: string;
  previewUrl: string | null;
  previewAlt: string;
  emptyText: string;
  pending: boolean;
  readOnly: boolean;
  message: Message;
  onFile: (file: File) => void;
  onRemove: () => void;
  extra?: ReactNode;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const canDrop = !readOnly && !pending;

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file && canDrop) onFile(file);
  };

  return (
    <div role="group" aria-labelledby={`${id}-label`} className="flex min-w-0 flex-col gap-2">
      <span id={`${id}-label`} className="font-heading text-lg leading-tight tracking-wide">
        {label}
      </span>
      <div
        onDragOver={(e) => {
          if (!canDrop) return;
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={`flex h-40 flex-col items-center justify-center gap-2 border-2 border-dashed border-primary p-3 text-center ${
          dragging ? "bg-surface ring-4 ring-secondary" : "bg-paper"
        }`}
      >
        {previewUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- fichier du bucket, dimensions inconnues
          <img src={previewUrl} alt={previewAlt} className="max-h-full max-w-full object-contain" />
        ) : readOnly ? (
          <span className="text-sm text-muted">{emptyText}</span>
        ) : (
          <>
            <span className="font-heading text-xl leading-none">Glissez le fichier ici</span>
            <span className="text-sm text-muted">ou choisissez un fichier : {hint}</span>
          </>
        )}
      </div>
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={input}
            type="file"
            accept={accept}
            aria-label={label}
            className="sr-only"
            tabIndex={-1}
            disabled={pending}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) onFile(file);
            }}
          />
          <Button type="button" variant="neutral" disabled={pending} onClick={() => input.current?.click()}>
            {previewUrl ? "Remplacer" : "Choisir un fichier"}
          </Button>
          {previewUrl && (
            <Button type="button" variant="danger" disabled={pending} onClick={onRemove}>
              Retirer
            </Button>
          )}
        </div>
      )}
      {extra}
      <p role="status" aria-live="polite" className={`text-sm ${message && !message.ok ? "font-semibold text-accent" : ""}`}>
        {message?.text ?? ""}
      </p>
    </div>
  );
}

/**
 * Logo et nom de la structure organisatrice, affiche du tournoi (onglet Infos). Les fichiers sont
 * préparés et envoyés depuis le navigateur, puis enregistrés par une action serveur ; en cas d'échec
 * le fichier envoyé est effacé. `readOnly` (tournoi archivé) : aperçus seuls.
 */
export function VisualsEditor({
  tournamentId,
  structureName,
  logoPath,
  logoUrl,
  posterUrl,
  posterPdfUrl,
  readOnly,
}: {
  tournamentId: string;
  structureName: string | null;
  /** Chemin actuel du logo, gardé quand seul le nom change. */
  logoPath: string | null;
  logoUrl: string | null;
  posterUrl: string | null;
  posterPdfUrl: string | null;
  readOnly: boolean;
}) {
  const [name, setName] = useState(structureName ?? "");
  const [logoMessage, setLogoMessage] = useState<Message>(null);
  const [posterMessage, setPosterMessage] = useState<Message>(null);
  const [nameMessage, setNameMessage] = useState<Message>(null);
  const [busy, setBusy] = useState<"logo" | "poster" | "name" | null>(null);
  const [, startTransition] = useTransition();
  const pending = busy !== null;

  const run = (
    which: "logo" | "poster" | "name",
    setMessage: (m: Message) => void,
    work: () => Promise<VisualsResult>,
    success: string,
  ) => {
    setBusy(which);
    setMessage({ ok: true, text: which === "name" ? "Enregistrement…" : "Préparation et envoi…" });
    startTransition(async () => {
      try {
        const result = await work();
        setMessage(result.ok ? { ok: true, text: success } : { ok: false, text: result.message });
      } catch {
        setMessage({ ok: false, text: SAVE_FAILED });
      } finally {
        setBusy(null);
      }
    });
  };

  /** Envoie un fichier puis l'enregistre ; efface ce qui a été envoyé si l'enregistrement échoue. */
  const upload = async (
    kind: "logo" | "poster",
    file: File,
    save: (prepared: { imagePath: string; pdfPath: string | null }) => Promise<VisualsResult>,
  ): Promise<VisualsResult> => {
    const prepared = await prepareAndUpload(tournamentId, kind, file);
    if ("error" in prepared) return { ok: false, message: prepared.error };
    const uploaded = [prepared.imagePath, ...(prepared.pdfPath ? [prepared.pdfPath] : [])];
    let result: VisualsResult;
    try {
      result = await save(prepared);
    } catch {
      result = { ok: false, message: SAVE_FAILED };
    }
    if (!result.ok) await removeUploaded(uploaded);
    return result;
  };

  const trimmedName = name.trim() || null;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-5 sm:grid-cols-2">
        <DropZone
          label="Logo de la structure organisatrice"
          hint="PNG, JPEG ou WebP"
          accept="image/png,image/jpeg,image/webp"
          previewUrl={logoUrl}
          previewAlt={structureName?.trim() || "Structure organisatrice"}
          emptyText="Aucun logo."
          pending={pending}
          readOnly={readOnly}
          message={logoMessage}
          onFile={(file) =>
            run(
              "logo",
              setLogoMessage,
              () => upload("logo", file, (p) => saveStructure(tournamentId, { logoPath: p.imagePath, name: trimmedName })),
              "Logo enregistré.",
            )
          }
          onRemove={() =>
            run("logo", setLogoMessage, () => saveStructure(tournamentId, { logoPath: null, name: trimmedName }), "Logo retiré.")
          }
        />
        <DropZone
          label="Affiche de l'événement"
          hint="image ou PDF (10 Mo max)"
          accept="image/png,image/jpeg,image/webp,application/pdf"
          previewUrl={posterUrl}
          previewAlt="Affiche du tournoi"
          emptyText="Aucune affiche."
          pending={pending}
          readOnly={readOnly}
          message={posterMessage}
          onFile={(file) =>
            run(
              "poster",
              setPosterMessage,
              () => upload("poster", file, (p) => savePoster(tournamentId, p)),
              "Affiche enregistrée.",
            )
          }
          onRemove={() =>
            run(
              "poster",
              setPosterMessage,
              () => savePoster(tournamentId, { imagePath: null, pdfPath: null }),
              "Affiche retirée.",
            )
          }
          extra={
            <>
              {posterPdfUrl && (
                <a href={posterPdfUrl} target="_blank" rel="noopener" className="text-sm font-semibold underline">
                  Télécharger l&apos;affiche (PDF)
                </a>
              )}
              <span className="text-xs text-muted">
                Affichée dans la liste des tournois et en grand sur la page du tournoi.
              </span>
            </>
          }
        />
      </div>

      {readOnly ? (
        <p className="text-sm">
          Nom de la structure : <strong>{structureName?.trim() || "non renseigné"}</strong>
        </p>
      ) : (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              "name",
              setNameMessage,
              () => saveStructure(tournamentId, { logoPath, name: trimmedName }),
              "Nom de la structure enregistré.",
            );
          }}
        >
          <div className="min-w-0 flex-1 basis-64">
            <Field label="Nom de la structure" hint="Texte alternatif du logo, 120 caractères maximum, facultatif.">
              <TextInput value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
            </Field>
          </div>
          <Button variant="secondary" disabled={pending}>
            Enregistrer le nom
          </Button>
          <p role="status" aria-live="polite" className={`w-full text-sm ${nameMessage && !nameMessage.ok ? "font-semibold text-accent" : ""}`}>
            {nameMessage?.text ?? ""}
          </p>
        </form>
      )}
    </div>
  );
}
