"use client";

import { useState, useTransition } from "react";
import { importTeams } from "@/app/espace/tournois/[id]/equipes/import/actions";
import { loadExcelJs } from "@/lib/registration/load-exceljs";
import { Button } from "@/components/ui/Button";
import { parseTemplateRows, TEMPLATE_SHEET, type ParseResult } from "@/lib/registration/excel-template";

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

/** Lecture du fichier dans le navigateur : choix, compte rendu, attestation, import. */
export function ExcelImport({ tournamentId, categories }: { tournamentId: string; categories: Category[] }) {
  const [report, setReport] = useState<ParseResult | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [attested, setAttested] = useState(false);
  const [serverErrors, setServerErrors] = useState<string[]>([]);
  const [reading, setReading] = useState(false);
  const [pending, startTransition] = useTransition();

  async function onFile(file: File | undefined) {
    setReport(null);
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
      setReport(parseTemplateRows(rows, categories));
    } catch {
      setFileError("Ce fichier n'a pas pu être lu : utilisez le modèle Excel (.xlsx) téléchargé ici.");
    } finally {
      setReading(false);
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
  const canImport = report !== null && report.errors.length === 0 && report.teams.length > 0 && attested;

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
            <ul className="list-disc pl-5">
              {report.teams.map((t) => (
                <li key={t.name.toLowerCase()}>
                  {t.name} : {t.players.length} joueur·se{t.players.length > 1 ? "s" : ""}
                </li>
              ))}
            </ul>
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
