"use client";

import { unstable_rethrow } from "next/navigation";
import { useRef, useState, useTransition, type MouseEvent } from "react";
import {
  placeWorkshop,
  removeSitePlan,
  unplaceWorkshop,
  uploadSitePlan,
  type PlanResult,
} from "@/app/(tournoi)/espace/tournois/[id]/plan/actions";
import { Button } from "@/components/ui/Button";
import { Field, Select, TextInput } from "@/components/ui/Field";
import { SitePlanView } from "./SitePlanView";

type Item = { id: string; number: number; label: string; x: number | null; y: number | null };

const pct = (v: number | null) => (v === null ? "" : String(Math.round(v * 1000) / 10));
const clamp = (v: number) => Math.min(1, Math.max(0, v));

export function SitePlanEditor({
  tournamentId,
  imageUrl,
  workshops,
}: {
  tournamentId: string;
  imageUrl: string | null;
  workshops: Item[];
}) {
  const [selected, setSelected] = useState(workshops[0]?.id ?? "");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const imageBox = useRef<HTMLDivElement>(null);
  const current = workshops.find((w) => w.id === selected);
  const [xText, setXText] = useState("");
  const [yText, setYText] = useState("");

  const run = (action: () => Promise<PlanResult>, success: string) =>
    startTransition(async () => {
      try {
        const result = await action();
        setMessage(result.ok ? { ok: true, text: success } : { ok: false, text: result.message });
      } catch (e) {
        unstable_rethrow(e);
        setMessage({ ok: false, text: "Enregistrement impossible, réessayez." });
      }
    });

  const place = (x: number, y: number) => {
    if (!current) return;
    run(() => placeWorkshop(tournamentId, current.id, clamp(x), clamp(y)), `${current.label} placé sur le plan.`);
  };

  const onImageClick = (e: MouseEvent<HTMLDivElement>) => {
    const rect = imageBox.current?.querySelector("img")?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;
    // La légende est dans la même zone : on ignore les clics hors de l'image.
    if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) return;
    place((e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height);
  };

  const onKeyboardPlace = () => {
    const x = Number(xText.replace(",", "."));
    const y = Number(yText.replace(",", "."));
    if (
      xText.trim() === "" ||
      yText.trim() === "" ||
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      x < 0 ||
      x > 100 ||
      y < 0 ||
      y > 100
    ) {
      setMessage({ ok: false, text: "Indiquez deux pourcentages entre 0 et 100." });
      return;
    }
    place(x / 100, y / 100);
  };

  const markers = workshops
    .filter((w) => w.x !== null && w.y !== null)
    .map((w) => ({ workshopId: w.id, label: w.label, x: w.x as number, y: w.y as number, number: w.number }));

  return (
    <div className="flex flex-col gap-4">
      <p role="status" aria-live="polite" className={`text-sm ${message && !message.ok ? "font-semibold" : ""}`}>
        {message ? `${message.ok ? "" : "Erreur : "}${message.text}` : ""}
      </p>

      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const data = new FormData(form);
          data.set("id", tournamentId);
          run(async () => {
            const result = await uploadSitePlan(data);
            if (result.ok) form.reset();
            return result;
          }, "Plan enregistré.");
        }}
      >
        <Field label={imageUrl ? "Remplacer l'image du plan" : "Image du plan"} hint="PNG, JPEG ou WebP, 2 Mo maximum.">
          <input
            type="file"
            name="image"
            accept="image/png,image/jpeg,image/webp"
            required
            className="min-h-11 text-sm file:mr-3 file:min-h-11 file:cursor-pointer file:border-2 file:border-primary file:bg-background file:px-3 file:font-heading file:text-lg file:tracking-wide"
          />
        </Field>
        <Button disabled={pending}>Téléverser</Button>
        {imageUrl && (
          <Button
            type="button"
            variant="danger"
            disabled={pending}
            onClick={() => run(() => removeSitePlan(tournamentId), "Plan retiré.")}
          >
            Retirer le plan
          </Button>
        )}
      </form>

      {!imageUrl ? (
        <p className="border-2 border-dashed border-primary bg-background px-4 py-3 text-sm">
          Aucun plan pour le moment. Téléversez une image pour placer les ateliers.
        </p>
      ) : workshops.length === 0 ? (
        <p className="border-2 border-dashed border-primary bg-background px-4 py-3 text-sm">
          Ajoutez d&apos;abord des ateliers dans l&apos;onglet Ateliers.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Atelier à placer">
              <Select
                value={selected}
                onChange={(e) => {
                  setSelected(e.target.value);
                  const w = workshops.find((i) => i.id === e.target.value);
                  setXText(pct(w?.x ?? null));
                  setYText(pct(w?.y ?? null));
                }}
              >
                {workshops.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.number}. {w.label}
                    {w.x !== null ? " (placé)" : ""}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Position horizontale (%)">
              <TextInput
                inputMode="decimal"
                value={xText}
                onChange={(e) => setXText(e.target.value)}
                className="w-28"
              />
            </Field>
            <Field label="Position verticale (%)">
              <TextInput
                inputMode="decimal"
                value={yText}
                onChange={(e) => setYText(e.target.value)}
                className="w-28"
              />
            </Field>
            <Button type="button" variant="secondary" disabled={pending || !current} onClick={onKeyboardPlace}>
              Placer
            </Button>
          </div>
          <p className="text-sm">
            Cliquez sur l&apos;image pour placer l&apos;atelier sélectionné, ou saisissez ses positions en pourcentage.
          </p>

          {/* Clic souris : l'équivalent clavier est le formulaire ci-dessus. */}
          <div ref={imageBox} onClick={onImageClick} className="cursor-crosshair" data-testid="plan-surface">
            <SitePlanView imageUrl={imageUrl} markers={markers} highlightId={selected} />
          </div>

          <ul className="flex flex-col gap-1 text-sm">
            {workshops.map((w) => (
              <li key={w.id} className="flex min-h-11 flex-wrap items-center gap-2 border-b-2 border-primary/15 py-1">
                <span>
                  <span className="font-heading text-lg leading-none">{w.number}</span> {w.label} :{" "}
                  {w.x === null ? "pas placé" : `${pct(w.x)} % / ${pct(w.y)} %`}
                </span>
                {w.x !== null && (
                  <Button
                    type="button"
                    variant="neutral"
                    disabled={pending}
                    aria-label={`Retirer ${w.label} du plan`}
                    onClick={() => run(() => unplaceWorkshop(tournamentId, w.id), `${w.label} retiré du plan.`)}
                  >
                    Retirer
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
