import { QrImage } from "@/components/public-schedule/QrImage";
import { appBaseUrl } from "@/lib/app-url";

/**
 * QR de la page courante (URL absolue APP_URL + chemin). Le serveur ne fait que construire l'adresse :
 * le SVG est généré dans le navigateur (limite de calcul des pages serveur).
 */
export function QrBlock({ path, label, fileName }: { path: string; label: string; fileName: string }) {
  const base = appBaseUrl(process.env);
  if (!base) return null;
  return <QrImage url={`${base}${path}`} label={label} fileName={fileName} />;
}
