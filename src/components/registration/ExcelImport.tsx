"use client";

import { useRef, useState, useTransition } from "react";
import { importTeams } from "@/app/(tournoi)/espace/tournois/[id]/equipes/import/actions";
import { loadExcelJs } from "@/lib/registration/load-exceljs";
import { Button } from "@/components/ui/Button";
import { parseTemplateRows, TEMPLATE_SHEET, type ParseResult } from "@/lib/registration/excel-template";
import { geocodeImportTeams, type GeocodeOutcome } from "@/lib/registration/geocode-players";

type Category = { id: string; label: string };

const MAX_FILE_BYTES = 5 * 1024 * 1024;

/** Valeur primitive d'une cellule exceljs (texte enrichi, formule, lien → texte ou résultat). */
function primitive(value: unknown): unknown {
  if (value === null || value === undefined) return "";
  if (value instanceof Date || typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (typeof value === "object") {
    const v = value as { richText?: { text: string }[]; result?: unknown; text?: unknown };
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text).join("");
    if ("result" in v) return primitive(v.result);
    if ("text" in v) return primitive(v.text);
  }
  return "";
}

const OUTCOME_LABELS: Record<GeocodeOutcome, string> = {
  located: "adresse localisée",
  not_found: "adresse non trouvée (quartier prioritaire et ZRR inconnus)",
  unavailable: "localisation indisponible (quartier prioritaire et ZRR inconnus)",
};

/** Bilan de la localisation, avec un avertissement si le service n'a pas répondu. */
function LocationNotice({ outcomes }: { outcomes: GeocodeOutcome[][] }) {
  const all = outcomes.flat();
  const located = all.filter((o) => o === "located").length;
  const unavailable = all.filter((o) => o === "unavailable").length;
  return (
    <>
      <p>
        Adresses localisées : {located} sur {all.length}. Les autres seront importées avec un quartier prioritaire et un classement ZRR
        « inconnus ».
      </p>
      {unavailable > 0 && (
        <p role="alert" className="font-semibold">
          Le service de localisation des adresses n&apos;a pas répondu pour {unavailable} adresse{unavailable > 1 ? "s" : ""} : l&apos;import reste possible.
        </p>
      )}
    </>
  );
}

/** Lecture du fichier dans le navigateur : choix, compte rendu, attestation, import. */
export function ExcelImport({ tournamentId, categories }: { tournamentId: string; categories: Category[] }) {
  const [report, setReport] = useState<ParseResult | null>(null);
  // Résultat de la localisation des adresses, dans l'ordre des équipes et des joueur·ses.
  const [outcomes, setOutcomes] = useState<GeocodeOutcome[][]>([]);
  const [locating, setLocating] = useState<{ done: number; total: number } | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [attested, setAttested] = useState(false);
  const [serverErrors, setServerErrors] = useState<string[]>([]);
  const [reading, setReading] = useState(false);
  const [pending, startTransition] = useTransition();
  // Un nouveau fichier invalide la localisation du précédent, encore en cours.
  const run = useRef(0);

  async function onFile(file: File | undefined) {
    const mine = ++run.current;
    setReport(null);
    setOutcomes([]);
    setLocating(null);
    setFileError(null);
    setServerErrors([]);
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      setFileError("Le fichier est trop volumineux (5 Mo au maximum).");
      return;
    }
    setReading(true);
    try {
      const ExcelJS = await loadExcelJs();
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await file.arrayBuffer());
      const sheet = wb.getWorksheet(TEMPLATE_SHEET) ?? wb.worksheets[0];
      if (!sheet) {
        setFileError("Le fichier ne contient aucune feuille.");
        return;
      }
      const width = Math.max(sheet.columnCount, 1);
      const rows: unknown[][] = [];
      for (let r = 1; r <= sheet.rowCount; r++) {
        const row = sheet.getRow(r);
        rows.push(Array.from({ length: width }, (_, c) => primitive(row.getCell(c + 1).value)));
      }
      const parsed = parseTemplateRows(rows, categories);
      setReport(parsed);
      if (parsed.errors.length === 0 && parsed.teams.length > 0) {
        setReading(false);
        setLocating({ done: 0, total: 0 });
        // La localisation ne bloque jamais l'import : sans réponse, les adresses restent « inconnues ».
        const located = await geocodeImportTeams(parsed.teams, (done, total) => {
          if (run.current === mine) setLocating({ done, total });
        });
        if (run.current !== mine) return;
        setReport({ ...parsed, teams: located.teams });
        setOutcomes(located.outcomes);
        setLocating(null);
      }
    } catch {
      setFileError("Ce fichier n'a pas pu être lu : utilisez le modèle Excel (.xlsx) téléchargé ici.");
    } finally {
      if (run.current === mine) {
        setReading(false);
        setLocating(null);
      }
    }
  }

  function submit() {
    if (!report) return;
    setServerErrors([]);
    startTransition(async () => {
      const result = await importTeams(tournamentId, report.teams, attested);
      // Succès : l'action redirige ; on n'arrive ici qu'en cas de refus.
      if (result && !result.ok) setServerErrors(result.errors);
    });
  }

  const playerCount = report?.teams.reduce((n, t) => n + t.players.length, 0) ?? 0;
  const canImport = report !== null && report.errors.length === 0 && report.teams.length > 0 && attested && locating === null;

  return (
    <div className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-sm">
        Fichier rempli (.xlsx)
        <input
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={(e) => void onFile(e.target.files?.[0])}
          className="rounded border border-muted bg-surface px-3 py-2 text-sm"
        />
      </label>

      {reading && <p role="status" className="text-sm">Lecture du fichier…</p>}
      {locating && (
        <p role="status" className="text-sm">
          Localisation des adresses : {locating.done} / {locating.total}
        </p>
      )}
      {fileError && (
        <p role="alert" className="rounded border border-primary bg-surface p-3 text-sm">
          {fileError}
        </p>
      )}

      {report && (
        <section aria-label="Compte rendu de lecture" className="flex flex-col gap-2 rounded border border-muted bg-surface p-3 text-sm">
          <p role="status" className="font-semibold">
            {report.teams.length} équipe{report.teams.length > 1 ? "s" : ""} trouvée{report.teams.length > 1 ? "s" : ""} ({playerCount}{" "}
            joueur·se{playerCount > 1 ? "s" : ""}).
          </p>
          {report.errors.length > 0 && (
            <div role="alert">
              <p className="font-semibold">Corrigez le fichier puis rechargez-le ({report.errors.length} erreur{report.errors.length > 1 ? "s" : ""}) :</p>
              <ul className="list-disc pl-5">
                {report.errors.slice(0, 50).map((e, i) => (
                  <li key={i}>
                    {e.global ? "" : `Ligne ${e.row} : `}
                    {e.message}
                  </li>
                ))}
              </ul>
              {report.errors.length > 50 && <p>… et {report.errors.length - 50} autres.</p>}
            </div>
          )}
          {report.errors.length === 0 && report.teams.length > 0 && (
            <>
              <ul className="list-disc pl-5">
                {report.teams.map((t, ti) => (
                  <li key={t.name.toLowerCase()}>
                    {t.name} : {t.players.length} joueur·se{t.players.length > 1 ? "s" : ""}
                    {outcomes[ti] && (
                      <details>
                        <summary className="cursor-pointer text-muted">
                          {outcomes[ti].filter((o) => o === "located").length} adresse(s) localisée(s) sur {t.players.length}
                        </summary>
                        <ul className="list-disc pl-5">
                          {t.players.map((p, pi) => (
                            <li key={pi}>
                              {p.firstName} {p.lastName} : {OUTCOME_LABELS[outcomes[ti][pi]]}
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </li>
                ))}
              </ul>
              {outcomes.length > 0 && <LocationNotice outcomes={outcomes} />}
            </>
          )}
        </section>
      )}

      {serverErrors.length > 0 && (
        <div role="alert" className="rounded border border-primary bg-surface p-3 text-sm">
          <p className="font-semibold">Import refusé : aucune équipe n&apos;a été créée.</p>
          <ul className="list-disc pl-5">
            {serverErrors.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        </div>
      )}

      {report && report.errors.length === 0 && report.teams.length > 0 && (
        <>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={attested} onChange={(e) => setAttested(e.target.checked)} className="mt-1" />
            <span>
              J&apos;atteste détenir l&apos;autorisation écrite du responsable légal de chaque joueur·se mineur·e et
              avoir informé les joueur·ses de l&apos;usage de leurs données.
            </span>
          </label>
          <Button type="button" onClick={submit} disabled={!canImport || pending} className="w-fit">
            {pending ? "Import en cours…" : "Importer"}
          </Button>
        </>
      )}
    </div>
  );
}
