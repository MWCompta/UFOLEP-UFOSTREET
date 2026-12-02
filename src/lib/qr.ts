import QRCode from "qrcode";

/** QR code en SVG (marge 1, correction d'erreur « M »), généré localement. */
export function qrSvg(url: string): Promise<string> {
  return QRCode.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
}
