"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field, TextInput } from "@/components/ui/Field";
import { HERO_IMAGES_MAX } from "@/domain/theme/tokens";
import { LOGO_MAX_BYTES, LOGO_TYPES } from "@/lib/admin/logo";

type Photo = { path: string; url: string | null };

/** Photos du bandeau d'accueil : ajout, retrait et ordre d'affichage. */
export function HeroImagesEditor({
  programId,
  photos,
  uploadAction,
  changeAction,
}: {
  programId: string;
  photos: Photo[];
  uploadAction: (formData: FormData) => Promise<void>;
  changeAction: (formData: FormData) => Promise<void>;
}) {
  const [fileError, setFileError] = useState<string | null>(null);
  const full = photos.length >= HERO_IMAGES_MAX;

  return (
    <section aria-labelledby="photos-accueil" className="panel flex flex-col gap-4 p-5">
      <h2 id="photos-accueil" className="font-heading text-3xl leading-none">
        Photos d&apos;accueil
      </h2>
      <p className="text-sm text-muted">
        Affichées en fondu dans le bandeau de la page d&apos;accueil, dans cet ordre ({photos.length}/{HERO_IMAGES_MAX}).
        Sans photo, le bandeau reste typographique sur fond sombre. N&apos;utilisez que des photos dont vous avez
        l&apos;autorisation de diffusion.
      </p>

      {photos.length > 0 && (
        <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {photos.map((photo, i) => (
            <li key={photo.path} className="flex flex-col gap-2 border-2 border-primary bg-paper p-2">
              {photo.url && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={photo.url} alt={`Photo d'accueil ${i + 1}`} className="aspect-video w-full border-2 border-primary object-cover" />
              )}
              <form action={changeAction} className="flex flex-wrap gap-2">
                <input type="hidden" name="programId" value={programId} />
                <input type="hidden" name="path" value={photo.path} />
                <Button
                  variant="secondary"
                  name="intent"
                  value="up"
                  disabled={i === 0}
                  aria-label={`Monter la photo ${i + 1}`}
                >
                  ↑
                </Button>
                <Button
                  variant="secondary"
                  name="intent"
                  value="down"
                  disabled={i === photos.length - 1}
                  aria-label={`Descendre la photo ${i + 1}`}
                >
                  ↓
                </Button>
                <Button variant="danger" name="intent" value="remove" className="ml-auto">
                  Retirer<span className="sr-only"> la photo {i + 1}</span>
                </Button>
              </form>
            </li>
          ))}
        </ol>
      )}

      {full ? (
        <p role="status" className="border-2 border-l-8 border-primary border-l-secondary bg-background px-4 py-3 text-sm">
          Nombre maximal de photos atteint : retirez-en une pour en ajouter une autre.
        </p>
      ) : (
        <form action={uploadAction} className="flex flex-col gap-2">
          <input type="hidden" name="programId" value={programId} />
          <Field label="Ajouter une photo" hint="PNG, JPEG ou WebP, 1 Mo maximum. Format paysage conseillé.">
            <TextInput
              type="file"
              name="photo"
              accept={Object.keys(LOGO_TYPES).join(",")}
              required
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file && (!Object.hasOwn(LOGO_TYPES, file.type) || file.size > LOGO_MAX_BYTES)) {
                  setFileError("Photo invalide : PNG, JPEG ou WebP, 1 Mo maximum.");
                  e.target.value = "";
                } else {
                  setFileError(null);
                }
              }}
            />
          </Field>
          {fileError && (
            <p role="alert" className="border-2 border-l-8 border-accent bg-background px-4 py-3 text-sm font-semibold">
              {fileError}
            </p>
          )}
          <Button variant="neutral" className="self-start">
            Envoyer la photo
          </Button>
        </form>
      )}
    </section>
  );
}
