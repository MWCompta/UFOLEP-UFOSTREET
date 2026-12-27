/**
 * Fabrique la présentation pour les financeurs et partenaires (PowerPoint).
 *
 * Usage : pnpm documents:presentation
 *
 * Chaîne : docs/documents/presentation/slides.ts → contrôle des secrets →
 * pptxgenjs (16:9) → public/documents/ufostreet-presentation-partenaires.pptx ;
 * la date de version est écrite dans src/content/documents/versions.json
 * (clé « presentation »).
 *
 * Mise en page : couverture et fin sur fond noir texturé avec le logo
 * UFOSTREET ; autres diapositives sur fond blanc, bandeau de titre noir,
 * accents jaunes ; logos UFOLEP et UFOLEP 54 sur chaque diapositive (blancs
 * sur le noir). Une diapositive avec `image` montre la capture à droite du
 * texte ; sans image, ses éléments sont des cartes numérotées. Le discours
 * va dans les commentaires de chaque diapositive.
 *
 * Script local de poste de développement : ne parle à aucun service.
 */
import { mkdir } from "node:fs/promises";
import path from "node:path";
import PptxGenJS from "pptxgenjs";
import { SLIDES, type Slide } from "../../docs/documents/presentation/slides";
import { assertNoSecrets } from "./secrets";
import { todayVersion, writeVersion } from "./versions";

const ROOT = path.resolve(__dirname, "../..");
const BRAND = path.join(ROOT, "public/brand");
const CAPTURES = path.join(ROOT, "docs/documents/captures");
const OUTPUT = path.join(ROOT, "public/documents/ufostreet-presentation-partenaires.pptx");

const NOIR = "111111";
const BLANC = "FFFFFF";
const JAUNE = "FFD400";
const GRIS = "4B5563";
const TITRE = "Bebas Neue";
const TEXTE = "Inter";

// Dimensions de LAYOUT_WIDE (pouces) et des images (pixels) utiles.
const W = 13.333;
const H = 7.5;
const MARGE = 0.6;
const BANDEAU = 1.35;
const LOGO_UFOLEP = { w: 567, h: 158 };
const LOGO_UFOLEP54 = { w: 273, h: 94 };
const CAPTURE_PX: Record<string, { w: number; h: number }> = {
  "classement-public-mobile.png": { w: 824, h: 1612 },
  "ecran-geant.png": { w: 3200, h: 1800 },
  "equipe-defis-mobile.png": { w: 824, h: 1678 },
  "planning-public-mobile.png": { w: 824, h: 1678 },
  "saisie-staff-mobile.png": { w: 824, h: 1558 },
};

const brand = (file: string) => path.join(BRAND, file);

type Objects = NonNullable<Parameters<PptxGenJS["defineSlideMaster"]>[0]["objects"]>;

/** Tuiles de la texture « mur » sur une zone noire. */
function texture(height: number): Objects {
  const size = Math.min(height, 2.5);
  const tiles: Objects = [];
  for (let y = 0; y < height - 0.01; y += size) {
    for (let x = 0; x < W; x += size) {
      tiles.push({ image: { x, y, w: size, h: Math.min(size, height - y), path: brand("texture-mur.png") } });
    }
  }
  return tiles;
}

/** Logos UFOLEP et UFOLEP 54 alignés à droite, à la hauteur donnée. */
function logos(variant: "blanc" | "couleur", y: number, h: number, right = W - MARGE): Objects {
  const w54 = (h * LOGO_UFOLEP54.w) / LOGO_UFOLEP54.h;
  const wUfolep = (h * LOGO_UFOLEP.w) / LOGO_UFOLEP.h;
  return [
    { image: { x: right - w54, y, w: w54, h, path: brand(`ufolep54-${variant}.png`) } },
    { image: { x: right - w54 - 0.3 - wUfolep, y, w: wUfolep, h, path: brand(`ufolep-${variant}.png`) } },
  ];
}

function logosWidth(h: number): number {
  return (h * LOGO_UFOLEP54.w) / LOGO_UFOLEP54.h + 0.3 + (h * LOGO_UFOLEP.w) / LOGO_UFOLEP.h;
}

function defineLayouts(pres: PptxGenJS): void {
  pres.defineSlideMaster({
    title: "CONTENU",
    background: { color: BLANC },
    objects: [
      { rect: { x: 0, y: 0, w: W, h: BANDEAU, fill: { color: NOIR } } },
      ...texture(BANDEAU),
      ...logos("blanc", (BANDEAU - 0.5) / 2, 0.5),
    ],
    slideNumber: { x: W - MARGE - 0.6, y: H - 0.45, w: 0.6, h: 0.3, fontFace: TEXTE, fontSize: 10, color: GRIS, align: "right" },
  });
  pres.defineSlideMaster({
    title: "NOIR",
    background: { color: NOIR },
    objects: [...texture(H)],
  });
}

/** Logos centrés en bas d'une diapositive noire. */
function logosCentres(slide: PptxGenJS.Slide, y: number, h: number): void {
  const right = W / 2 + logosWidth(h) / 2;
  for (const o of logos("blanc", y, h, right)) {
    if ("image" in o && o.image) slide.addImage({ ...o.image });
  }
}

/** Texte sur un coup de pinceau jaune, centré horizontalement. */
function surPinceau(slide: PptxGenJS.Slide, text: string, y: number, w: number, h: number, options: PptxGenJS.TextPropsOptions): void {
  const x = (W - w) / 2;
  slide.addImage({ path: brand("pinceau-jaune.png"), x, y, w, h });
  slide.addText(text, { x, y, w, h, align: "center", valign: "middle", color: NOIR, margin: 0, isTextBox: true, ...options });
}

function couverture(pres: PptxGenJS, s: Slide): void {
  const slide = pres.addSlide({ masterName: "NOIR" });
  const logoW = 6.6;
  slide.addImage({ path: brand("ufostreet-league-blanc.png"), x: (W - logoW) / 2, y: 0.9, w: logoW, h: (logoW * 348) / 1000, altText: s.title });
  if (s.line) surPinceau(slide, s.line.toUpperCase(), 3.65, 7, 1.09, { fontFace: TITRE, fontSize: 54 });
  if (s.points?.[0]) {
    slide.addText(s.points[0], { x: 1.5, y: 5.0, w: W - 3, h: 0.6, align: "center", fontFace: TEXTE, fontSize: 20, color: BLANC, isTextBox: true });
  }
  logosCentres(slide, 6.35, 0.6);
  slide.addNotes(s.notes);
}

function fin(pres: PptxGenJS, s: Slide): void {
  const slide = pres.addSlide({ masterName: "NOIR" });
  slide.addText(s.title.toUpperCase(), { x: MARGE, y: 0.55, w: W - 2 * MARGE, h: 0.9, align: "center", fontFace: TITRE, fontSize: 48, color: BLANC, margin: 0, isTextBox: true });
  if (s.line) {
    slide.addText(s.line, { x: 0.8, y: 1.5, w: W - 1.6, h: 0.9, align: "center", fontFace: TEXTE, fontSize: 20, color: BLANC, isTextBox: true });
  }
  const logoW = 3.0;
  slide.addImage({ path: brand("ufostreet-blanc.png"), x: (W - logoW) / 2, y: 2.6, w: logoW, h: (logoW * 595) / 1000, altText: "UFOSTREET" });
  (s.points ?? []).forEach((point, i) => {
    surPinceau(slide, point, 4.6 + i * 0.95, 8, 0.85, { fontFace: TEXTE, fontSize: 22, bold: true });
  });
  logosCentres(slide, 6.35, 0.6);
  slide.addNotes(s.notes);
}

/** Bandeau : titre en Bebas Neue, plus petit s'il est long. */
function titre(slide: PptxGenJS.Slide, text: string): void {
  const w = W - MARGE - logosWidth(0.5) - MARGE - 0.4;
  slide.addText(text.toUpperCase(), {
    x: MARGE, y: 0.1, w, h: BANDEAU - 0.2,
    fontFace: TITRE, fontSize: text.length > 34 ? 32 : 40, color: BLANC, valign: "middle", margin: 0, isTextBox: true,
  });
}

/** Petit carré jaune numéroté, motif commun des éléments. */
function numero(slide: PptxGenJS.Slide, n: number, x: number, y: number, size: number): void {
  slide.addText(String(n).padStart(2, "0"), {
    shape: "rect", x, y, w: size, h: size, fill: { color: JAUNE }, line: { color: NOIR, width: 1.5 },
    fontFace: TITRE, fontSize: Math.round(size * 44), color: NOIR, align: "center", valign: "middle", margin: 0,
  });
}

function avecImage(pres: PptxGenJS, s: Slide, image: string): void {
  const slide = pres.addSlide({ masterName: "CONTENU" });
  titre(slide, s.title);
  const px = CAPTURE_PX[image];
  if (!px) throw new Error(`Capture sans dimensions connues : ${image}`);
  const large = px.w > px.h;
  // Capture : grande à droite (écran) ou téléphone en hauteur.
  const ih = large ? 3.6 : 5.0;
  const iw = (ih * px.w) / px.h;
  const ix = W - MARGE - iw - (large ? 0 : 0.6);
  const iy = large ? 2.3 : 1.75;
  slide.addShape("rect", { x: ix + 0.12, y: iy + 0.12, w: iw, h: ih, fill: { color: NOIR }, line: { color: NOIR, width: 0 } });
  slide.addShape("rect", { x: ix - 0.03, y: iy - 0.03, w: iw + 0.06, h: ih + 0.06, fill: { color: BLANC }, line: { color: NOIR, width: 2 } });
  slide.addImage({ path: path.join(CAPTURES, image), x: ix, y: iy, w: iw, h: ih, altText: `Capture d'écran : ${s.title}` });

  const tw = ix - MARGE - 0.6;
  if (s.line) {
    slide.addText(s.line, { x: MARGE, y: 1.75, w: tw, h: 1.45, fontFace: TEXTE, fontSize: 22, bold: true, color: NOIR, valign: "top", margin: 0, isTextBox: true });
  }
  (s.points ?? []).forEach((point, i) => {
    const y = 3.55 + i * 1.05;
    numero(slide, i + 1, MARGE, y, 0.6);
    slide.addText(point, { x: MARGE + 0.85, y: y - 0.1, w: tw - 0.85, h: 0.8, fontFace: TEXTE, fontSize: 17, color: NOIR, valign: "middle", margin: 0, isTextBox: true });
  });
  slide.addNotes(s.notes);
}

function avecCartes(pres: PptxGenJS, s: Slide): void {
  const slide = pres.addSlide({ masterName: "CONTENU" });
  titre(slide, s.title);
  if (s.line) {
    slide.addText(s.line, { x: MARGE, y: 1.75, w: W - 2 * MARGE, h: 1.1, fontFace: TEXTE, fontSize: 24, bold: true, color: NOIR, valign: "top", margin: 0, isTextBox: true });
  }
  const points = s.points ?? [];
  const gap = 0.5;
  const cw = (W - 2 * MARGE - gap * (points.length - 1)) / Math.max(points.length, 1);
  const cy = 3.35;
  const ch = 2.6;
  points.forEach((point, i) => {
    const x = MARGE + i * (cw + gap);
    slide.addShape("rect", { x: x + 0.12, y: cy + 0.12, w: cw, h: ch, fill: { color: NOIR }, line: { color: NOIR, width: 0 } });
    slide.addShape("rect", { x, y: cy, w: cw, h: ch, fill: { color: BLANC }, line: { color: NOIR, width: 2 } });
    numero(slide, i + 1, x + 0.35, cy + 0.35, 0.75);
    slide.addText(point, { x: x + 0.35, y: cy + 1.3, w: cw - 0.7, h: ch - 1.5, fontFace: TEXTE, fontSize: 20, bold: true, color: NOIR, valign: "top", margin: 0, isTextBox: true });
  });
  slide.addNotes(s.notes);
}

async function main(): Promise<void> {
  const allText = SLIDES.flatMap((s) => [s.title, s.line ?? "", ...(s.points ?? []), s.notes]).join("\n");
  assertNoSecrets(allText, "docs/documents/presentation/slides.ts");

  const pres = new PptxGenJS();
  pres.layout = "LAYOUT_WIDE";
  pres.title = "UFOSTREET League — présentation partenaires";
  pres.author = "UFOLEP";
  pres.company = "UFOLEP";
  pres.theme = { headFontFace: TITRE, bodyFontFace: TEXTE };
  defineLayouts(pres);

  SLIDES.forEach((s, i) => {
    if (i === 0) couverture(pres, s);
    else if (i === SLIDES.length - 1) fin(pres, s);
    else if (s.image) avecImage(pres, s, s.image);
    else avecCartes(pres, s);
  });

  await mkdir(path.dirname(OUTPUT), { recursive: true });
  await pres.writeFile({ fileName: OUTPUT });
  const version = todayVersion();
  await writeVersion("presentation", version);
  console.log(`Présentation produite : ${path.relative(ROOT, OUTPUT)} (${SLIDES.length} diapositives, version ${version})`);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
