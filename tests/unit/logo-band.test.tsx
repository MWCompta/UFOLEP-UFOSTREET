import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LogoBand } from "@/components/theme/LogoBand";
import { SiteFooter } from "@/components/theme/SiteFooter";
import { BRAND } from "@/lib/brand/assets";

const imgs = (html: string) => html.match(/<img[^>]*>/g) ?? [];
const alt = (img: string) => img.match(/alt="([^"]*)"/)?.[1];

describe("bandeau des logos", () => {
  it("sans structure : les deux logos UFOLEP seulement", () => {
    const html = renderToStaticMarkup(<LogoBand />);
    const list = imgs(html);
    expect(list).toHaveLength(2);
    expect(list.map(alt)).toEqual(["UFOLEP", "UFOLEP Meurthe-et-Moselle"]);
  });

  it("avec structure : trois logos, celui du centre porte le nom de la structure", () => {
    const html = renderToStaticMarkup(<LogoBand structure={{ url: "/x.png", alt: "Ligue" }} />);
    const list = imgs(html);
    expect(list).toHaveLength(3);
    expect(alt(list[1])).toBe("Ligue");
    expect(list[1]).toContain('src="/x.png"');
  });

  it("masqué à l'impression", () => {
    const html = renderToStaticMarkup(<LogoBand compact />);
    // React place d'abord des <link rel="preload"> pour les images : la racine est le premier <div>.
    const root = html.match(/<div[^>]*>/)?.[0] ?? "";
    expect(root).toMatch(/class="[^"]*print:hidden/);
  });
});

describe("bas de page", () => {
  const year = String(new Date().getFullYear());

  it("slogan, copyright de l'année et logos UFOLEP blancs", () => {
    const html = renderToStaticMarkup(<SiteFooter contact={null} signedIn={false} />);
    expect(html).toContain("Fais vivre le ballon");
    expect(html).toContain(`UFOSTREET League, un dispositif de l&#x27;UFOLEP · © ${year}`);
    const srcs = imgs(html).map((i) => i.match(/src="([^"]*)"/)?.[1]);
    expect(srcs).toContain(BRAND.ufolep.white);
    expect(srcs).toContain(BRAND.ufolep54.white);
    expect(html).not.toContain("Mentions légales");
  });

  it("lien « Se connecter » hors connexion, « Mon espace » une fois connecté (comme l'en-tête)", () => {
    const out = renderToStaticMarkup(<SiteFooter contact={null} signedIn={false} />);
    expect(out).toContain('href="/connexion"');
    expect(out).not.toContain("Mon espace");
    const inside = renderToStaticMarkup(<SiteFooter contact={null} signedIn />);
    expect(inside).toContain('href="/espace"');
    expect(inside).toContain("Mon espace");
    expect(inside).not.toContain("Se connecter");
  });

  it("sans contact : pas de colonne Contact", () => {
    expect(renderToStaticMarkup(<SiteFooter contact={null} signedIn={false} />)).not.toContain(">Contact<");
    expect(renderToStaticMarkup(<SiteFooter contact={{}} signedIn={false} />)).not.toContain(">Contact<");
  });

  it("avec contact : colonne Contact avec ses champs", () => {
    const html = renderToStaticMarkup(
      <SiteFooter
        signedIn={false}
        contact={{ name: "UFOLEP Meurthe-et-Moselle", phone: "03 83 28 70 28", instagram: "ufolep54" }}
      />,
    );
    expect(html).toContain(">Contact<");
    expect(html).toContain("UFOLEP Meurthe-et-Moselle");
    expect(html).toContain('href="tel:0383287028"');
    expect(html).toContain("ufolep54");
  });
});
