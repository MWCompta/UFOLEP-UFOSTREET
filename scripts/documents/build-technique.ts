/**
 * Fabrique le document technique PDF à partir des chapitres Markdown.
 *
 * Usage : pnpm documents:technique
 *
 * Chaîne : docs/documents/technique/NN-*.md (dans l'ordre) → contrôle des
 * secrets → HTML (marked) → gabarit scripts/documents/template/ mis en page
 * par Paged.js → PDF imprimé par Chromium (Playwright). Sortie :
 * public/documents/ufostreet-document-technique.pdf ; la date de version est
 * écrite dans src/content/documents/versions.json (clé « technique »).
 *
 * Script local de poste de développement : ne parle à aucun service. Le
 * navigateur est celui de Playwright, ou PW_CHROMIUM_PATH s'il est défini.
 *
 * Conventions des chapitres : le premier titre « # » est le titre du
 * chapitre ; les « ## » entrent au sommaire ; un encadré « À retenir » s'écrit
 * « > **À retenir** … » ; schémas en HTML ou SVG directement dans le texte.
 * Le fichier 00-sommaire.md donne le titre et l'introduction du sommaire.
 */
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Marked, type Tokens } from "marked";
import { chromium } from "@playwright/test";
import { assertNoSecrets } from "./secrets";
import { todayVersion, writeVersion } from "./versions";

const ROOT = path.resolve(__dirname, "../..");
const CHAPTERS_DIR = path.join(ROOT, "docs/documents/technique");
const TEMPLATE_DIR = path.join(__dirname, "template");
const OUTPUT = path.join(ROOT, "public/documents/ufostreet-document-technique.pdf");
const PAGED = path.join(ROOT, "node_modules/pagedjs/dist/paged.polyfill.js");

type Heading = { depth: 1 | 2; id: string; html: string };
type Chapter = { file: string; headings: Heading[]; body: string };

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function renderMarkdown(source: string, prefix: string): { headings: Heading[]; html: string } {
  const headings: Heading[] = [];
  const md = new Marked({ gfm: true });
  md.use({
    renderer: {
      heading(this: { parser: { parseInline(t: Tokens.Heading["tokens"]): string } }, token: Tokens.Heading) {
        const html = this.parser.parseInline(token.tokens);
        if (token.depth > 2) return `<h${token.depth}>${html}</h${token.depth}>\n`;
        const id = `${prefix}-${headings.length}`;
        headings.push({ depth: token.depth as 1 | 2, id, html });
        return `<h${token.depth} id="${id}">${html}</h${token.depth}>\n`;
      },
      blockquote(this: { parser: { parse(t: Tokens.Blockquote["tokens"]): string } }, token: Tokens.Blockquote) {
        const inner = this.parser.parse(token.tokens);
        const retenir = /^<p><strong>À retenir<\/strong>/.test(inner.trim());
        return retenir ? `<aside class="a-retenir">${inner}</aside>\n` : `<blockquote>${inner}</blockquote>\n`;
      },
    },
  });
  return { headings, html: md.parse(source, { async: false }) };
}

async function readChapters(): Promise<{ toc: { title: string; intro: string }; chapters: Chapter[] }> {
  const files = (await readdir(CHAPTERS_DIR)).filter((f) => /^\d{2}-.+\.md$/.test(f)).sort();
  let toc = { title: "Sommaire", intro: "" };
  const chapters: Chapter[] = [];
  for (const file of files) {
    const source = await readFile(path.join(CHAPTERS_DIR, file), "utf8");
    assertNoSecrets(source, `docs/documents/technique/${file}`);
    const prefix = `c${file.slice(0, 2)}`;
    const { headings, html } = renderMarkdown(source, prefix);
    if (headings[0]?.depth !== 1) throw new Error(`${file} : le chapitre doit commencer par un titre « # ».`);
    if (file.startsWith("00-")) {
      toc = { title: headings[0].html, intro: html.replace(/<h1[^>]*>.*?<\/h1>\n?/, "") };
      continue;
    }
    chapters.push({ file, headings, body: html });
  }
  return { toc, chapters };
}

function chapterHtml(ch: Chapter, n: number): string {
  const [title] = ch.headings;
  const body = ch.body.replace(/<h1[^>]*>.*?<\/h1>\n?/, "");
  return `<section class="chapter" data-source="${escapeHtml(ch.file)}">
<header class="chapter-band"><span class="chapter-num">Chapitre ${n}</span><h1 id="${title.id}">${title.html}</h1></header>
${body}
</section>`;
}

function tocHtml(chapters: Chapter[]): string {
  return chapters
    .flatMap((ch, i) =>
      ch.headings.map((h) =>
        h.depth === 1
          ? `<li class="toc-h1"><a href="#${h.id}"><span class="num">${i + 1}</span><span class="t">${h.html}</span><span class="dots"></span></a></li>`
          : `<li class="toc-h2"><a href="#${h.id}"><span class="t">${h.html}</span><span class="dots"></span></a></li>`,
      ),
    )
    .join("\n");
}

async function main() {
  const version = todayVersion();
  const base = `${pathToFileURL(ROOT).href}/`;
  const { toc, chapters } = await readChapters();

  const fill = (s: string, values: Record<string, string>) =>
    s.replace(/\{\{([A-Z_]+)\}\}/g, (m, k: string) => values[k] ?? m);

  const css = fill(await readFile(path.join(TEMPLATE_DIR, "technique.css"), "utf8"), { BASE: base, VERSION: version });
  const html = fill(await readFile(path.join(TEMPLATE_DIR, "technique.html"), "utf8"), {
    CSS: css,
    BASE: base,
    VERSION: version,
    PAGED: pathToFileURL(PAGED).href,
    TOC_TITLE: toc.title,
    TOC_INTRO: toc.intro.replace(/<p>/, '<p class="toc-intro">'),
    TOC: tocHtml(chapters),
    CHAPTERS: chapters.map((ch, i) => chapterHtml(ch, i + 1)).join("\n\n"),
  });
  assertNoSecrets(html, "document technique (HTML assemblé)");

  const work = await mkdtemp(path.join(tmpdir(), "ufostreet-technique-"));
  const htmlFile = path.join(work, "technique.html");
  await writeFile(htmlFile, html);

  const browser = await chromium.launch(
    process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
  );
  try {
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(pathToFileURL(htmlFile).href, { waitUntil: "load" });
    await page
      .waitForFunction(() => (window as unknown as { __pagedDone?: boolean }).__pagedDone === true, undefined, {
        timeout: 60_000,
      })
      .catch(() => {
        throw new Error(`Paged.js n'a pas terminé la mise en page. ${errors.join(" ; ")}`);
      });
    const pages = await page.locator(".pagedjs_page").count();
    await mkdir(path.dirname(OUTPUT), { recursive: true });
    await page.pdf({ path: OUTPUT, preferCSSPageSize: true, printBackground: true });
    await writeVersion("technique", version);
    console.log(`Document technique produit : ${path.relative(ROOT, OUTPUT)} (${pages} pages, version ${version}).`);
  } finally {
    await browser.close();
    await rm(work, { recursive: true, force: true });
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
