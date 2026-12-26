"use client";

import { useId, useRef, useState, type DragEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { NOTICE } from "@/components/ui/Notice";

export type DropZoneMessage = { ok: boolean; text: string } | null;

/**
 * Zone de dépôt d'un visuel (logo, affiche) : glisser-déposer ou bouton « Choisir un fichier »,
 * aperçu, « Remplacer » / « Retirer », message en direct. Un fichier lâché n'ouvre jamais l'onglet :
 * le glisser-déposer est toujours intercepté, et ignoré en lecture seule ou pendant un envoi.
 */
export function DropZone({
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
  message: DropZoneMessage;
  onFile: (file: File) => void;
  onRemove: () => void;
  extra?: ReactNode;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const canDrop = !readOnly && !pending;

  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = canDrop ? "copy" : "none";
    if (canDrop) setDragging(true);
  };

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
        onDragOver={onDragOver}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={`flex h-40 flex-col items-center justify-center gap-2 border-2 border-dashed border-primary p-3 text-center ${
          dragging ? "bg-surface ring-4 ring-secondary" : "bg-paper"
        }`}
      >
        {previewUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- fichier du bucket ou local, dimensions inconnues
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
      <p role="status" aria-live="polite" className={`text-sm ${message && !message.ok ? NOTICE.inline : ""}`}>
        {message?.text ?? ""}
      </p>
    </div>
  );
}
