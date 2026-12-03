import { describe, expect, it } from "vitest";
import { chunk, parseFrrCsv, parseQpvGeoJson } from "../../scripts/lib/priority-areas";

const square = (x0: number, y0: number, x1: number, y1: number) => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
  [x0, y0],
];

const fc = (features: unknown[]) => JSON.stringify({ type: "FeatureCollection", features });

describe("parseQpvGeoJson", () => {
  it("Polygon et MultiPolygon → lignes avec rectangle englobant (anneaux extérieurs)", () => {
    const rows = parseQpvGeoJson(
      fc([
        {
          type: "Feature",
          properties: { code_qp: "QN05401M", lib_qp: "Haut-du-Lièvre", insee_com: "54395" },
          geometry: { type: "Polygon", coordinates: [square(6.1, 48.6, 6.2, 48.7), square(6.12, 48.62, 6.14, 48.64)] },
        },
        {
          type: "Feature",
          properties: { code_qp: "QN05702M", lib_qp: "Borny", insee_com: "57463" },
          geometry: { type: "MultiPolygon", coordinates: [[square(6.2, 49.1, 6.3, 49.2)], [square(6.4, 49.0, 6.5, 49.05)]] },
        },
      ]),
    );
    expect(rows).toEqual([
      {
        code: "QN05401M",
        name: "Haut-du-Lièvre",
        commune_insee: "54395",
        min_lon: 6.1,
        min_lat: 48.6,
        max_lon: 6.2,
        max_lat: 48.7,
        rings: [[square(6.1, 48.6, 6.2, 48.7), square(6.12, 48.62, 6.14, 48.64)]],
      },
      {
        code: "QN05702M",
        name: "Borny",
        commune_insee: "57463",
        min_lon: 6.2,
        min_lat: 49.0,
        max_lon: 6.5,
        max_lat: 49.2,
        rings: [[square(6.2, 49.1, 6.3, 49.2)], [square(6.4, 49.0, 6.5, 49.05)]],
      },
    ]);
  });

  it("même code sur plusieurs entités : polygones réunis ; propriétés configurables", () => {
    const rows = parseQpvGeoJson(
      fc([
        { type: "Feature", properties: { CODE: "Q1", NOM: "A" }, geometry: { type: "Polygon", coordinates: [square(0, 0, 1, 1)] } },
        { type: "Feature", properties: { CODE: "Q1", NOM: "A" }, geometry: { type: "Polygon", coordinates: [square(2, 2, 3, 3)] } },
      ]),
      { code: "CODE", name: "NOM", commune: "INSEE" },
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ code: "Q1", name: "A", commune_insee: null, min_lon: 0, max_lon: 3, max_lat: 3 });
    expect(rows[0].rings).toHaveLength(2);
  });

  it("refuse les fichiers non conformes", () => {
    expect(() => parseQpvGeoJson("{}")).toThrow(/FeatureCollection/);
    const point = { type: "Feature", properties: { code_qp: "Q" }, geometry: { type: "Point", coordinates: [0, 0] } };
    expect(() => parseQpvGeoJson(fc([point]))).toThrow(/Polygon/);
    const noCode = { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [square(0, 0, 1, 1)] } };
    expect(() => parseQpvGeoJson(fc([noCode]))).toThrow(/code_qp/);
    // Lambert 93 (mètres) au lieu de WGS84.
    const lambert = { type: "Feature", properties: { code_qp: "Q" }, geometry: { type: "Polygon", coordinates: [square(930000, 6800000, 931000, 6801000)] } };
    expect(() => parseQpvGeoJson(fc([lambert]))).toThrow(/WGS84/);
  });
});

describe("parseFrrCsv", () => {
  it("lit la colonne INSEE (séparateur détecté, BOM, guillemets, zéro initial, doublons)", () => {
    const csv = '﻿insee_com;nom_com;dep\r\n88001;"Les Ableuvenettes";88\n2A004;Ajaccio;2A\n1001;"L\'Abergement ""test""";01\n88001;Doublon;88\n';
    expect(parseFrrCsv(csv)).toEqual([
      { insee_code: "88001", name: "Les Ableuvenettes" },
      { insee_code: "2A004", name: "Ajaccio" },
      { insee_code: "01001", name: 'L\'Abergement "test"' },
    ]);
  });

  it("colonnes configurables, séparateur virgule", () => {
    expect(parseFrrCsv("CODGEO,LIBGEO\n54395,Nancy\n", { insee: "CODGEO", name: "LIBGEO" })).toEqual([
      { insee_code: "54395", name: "Nancy" },
    ]);
  });

  it("refuse une colonne absente ou un code invalide", () => {
    expect(() => parseFrrCsv("code;nom\n54395;Nancy\n")).toThrow(/insee_com/);
    expect(() => parseFrrCsv("insee_com\nABCDE\n")).toThrow(/ligne 2/);
  });
});

describe("chunk", () => {
  it("lots de 500 au plus", () => {
    const batches = chunk(Array.from({ length: 1201 }, (_, i) => i));
    expect(batches.map((b) => b.length)).toEqual([500, 500, 201]);
  });
});
