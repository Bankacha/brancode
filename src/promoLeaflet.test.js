import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { leafletPeriodFromText, linesFromTextItems, readLeafletPages } from "./promoLeaflet.js";

const item = (str, x, y) => ({ str, transform: [1, 0, 0, 1, x, y] });

// The header of the October 2026 leaflet: Šifra first, three-line "Finalna cena na lifletu".
const octoberHeader = (y = 700) => [
  item("Finalna", 350, y + 15),
  item("Sifra", 20, y + 7), item("Dodatna", 432, y + 7),
  item("EAN", 76, y), item("Naziv artikla", 165, y), item("cena na", 349, y), item("Marza", 396, y),
  item("SubSys", 20, y - 7), item("podrska", 433, y - 7),
  item("lifletu", 353, y - 15),
];
const octoberRow = (y, sifra, ean, name, price, marza = "21%") => [
  item(sifra, 20, y), item(ean, 76, y), item(name, 165, y), item(price, 351, y), item(marza, 400, y), item("101.50", 486, y),
];

// The header of the December 2026 leaflet: a "Br." column before METRO šifra.
const decemberHeader = (y = 700) => [
  item("Finalna", 417, y + 15),
  item("METRO", 78, y + 7), item("Dodatna", 530, y + 7),
  item("Br.", 57, y), item("EAN", 126, y), item("Naziv artikla", 218, y), item("cena na", 415, y), item("Marza", 476, y),
  item("sifra", 78, y - 7), item("podrska", 531, y - 7),
  item("lifletu", 420, y - 15),
];
const decemberRow = (y, br, sifra, ean, name, price, marza = "20.61%") => [
  ...(br ? [item(br, 61, y)] : []),
  item(sifra, 78, y), item(ean, 126, y), ...(name ? [item(name, 218, y)] : []), item(price, 418, y), item(marza, 473, y),
  item("0%", 543, y), item("430.00", 586, y),
];

describe("readLeafletPages", () => {
  it("reads the October layout: Šifra first, whole-number Marža", () => {
    const { rows } = readLeafletPages([[
      ...octoberHeader(),
      ...octoberRow(650, "74024", "8606033882020", "VOX PEGLA DBL 2550", "2199.99"),
      ...octoberRow(634, "376661", "5000112546842", "1.5 FANTA SOK GAZ PET", "144.99", "16%"),
    ]]);
    expect(rows).toEqual([
      { ean: "8606033882020", name: "VOX PEGLA DBL 2550", price: 2199.99 },
      { ean: "5000112546842", name: "1.5 FANTA SOK GAZ PET", price: 144.99 },
    ]);
  });

  it("reads the December layout: Br. first, decimal Marža, rows of a group without Br.", () => {
    const { rows } = readLeafletPages([[
      ...decemberHeader(),
      ...decemberRow(650, "1", "73256", "4894926471763", "NOZ 20.5cm", "649.99"),
      ...decemberRow(634, "12", "70647", "8600609005295", "250G FINE LIFE TRAPIST", "339.99", "19.12%"),
      ...decemberRow(618, null, "70648", "8600609005301", "250G FINE LIFE GAUDA", "339.99", "19.12%"),
    ]]);
    expect(rows).toEqual([
      { ean: "4894926471763", name: "NOZ 20.5cm", price: 649.99 },
      { ean: "8600609005295", name: "250G FINE LIFE TRAPIST", price: 339.99 },
      { ean: "8600609005301", name: "250G FINE LIFE GAUDA", price: 339.99 },
    ]);
  });

  it("takes the price from its column, whatever numbers the name holds", () => {
    const { rows } = readLeafletPages([[
      ...octoberHeader(),
      ...octoberRow(650, "1001", "8600005000122", "MAJONEZ 175 2.8%T", "84.99", "25%"),
      ...octoberRow(634, "1002", "8606004251657", "SOK NEKTAR 1,00 L", "185,00"),
    ]]);
    expect(rows).toEqual([
      { ean: "8600005000122", name: "MAJONEZ 175 2.8%T", price: 84.99 },
      { ean: "8606004251657", name: "SOK NEKTAR 1,00 L", price: 185 },
    ]);
  });

  it("reads a long price that starts left of its header (numbers are right-aligned)", () => {
    const { rows } = readLeafletPages([[
      ...decemberHeader(),
      item("5", 61, 650), item("55952", 78, 650), item("8606019601355", 126, 650), item("VOX MIKSER", 218, 650),
      item("12999.99", 409, 650), item("20.00%", 473, 650),
    ]]);
    expect(rows).toEqual([{ ean: "8606019601355", name: "VOX MIKSER", price: 12999.99 }]);
  });

  it("joins a name wrapped onto the lines just above and below its row", () => {
    const { rows } = readLeafletPages([[
      ...decemberHeader(),
      ...decemberRow(650, null, "369184", "4084500981614", "450 ML FAIRY KAMILICA", "179.99"),
      item("450 ML FAIRY NAR & CRVENA", 218, 634.1),
      ...decemberRow(626.6, null, "369187", "4084500981935", null, "179.99"),
      item("POMORANDZA", 218, 618.9),
      ...decemberRow(603, "47", "248359", "8606003130151", "750ML AXEL SGRASSO REFILL", "259.99"),
    ]]);
    expect(rows).toEqual([
      { ean: "4084500981614", name: "450 ML FAIRY KAMILICA", price: 179.99 },
      { ean: "4084500981935", name: "450 ML FAIRY NAR & CRVENA POMORANDZA", price: 179.99 },
      { ean: "8606003130151", name: "750ML AXEL SGRASSO REFILL", price: 259.99 },
    ]);
  });

  it("gives a wrapped name to the row without a name, even when rows are tighter", () => {
    const { rows } = readLeafletPages([[
      ...decemberHeader(),
      ...decemberRow(650, null, "369184", "4084500981614", "450 ML FAIRY KAMILICA", "179.99"),
      item("450 ML FAIRY NAR & CRVENA", 218, 642.5),
      ...decemberRow(635, null, "369187", "4084500981935", null, "179.99"),
      item("POMORANDZA", 218, 627.5),
      ...decemberRow(620, "47", "248359", "8606003130151", "750ML AXEL SGRASSO REFILL", "259.99"),
    ]]);
    expect(rows.map((r) => r.name)).toEqual(["450 ML FAIRY KAMILICA", "450 ML FAIRY NAR & CRVENA POMORANDZA", "750ML AXEL SGRASSO REFILL"]);
  });

  it("takes the columns again from a page that repeats the header elsewhere", () => {
    const { rows } = readLeafletPages([
      [...octoberHeader(), ...octoberRow(650, "74024", "8606033882020", "VOX PEGLA DBL 2550", "2199.99")],
      [...decemberHeader(), ...decemberRow(650, "1", "73256", "4894926471763", "NOZ 20.5cm", "649.99")],
    ]);
    expect(rows).toEqual([
      { ean: "8606033882020", name: "VOX PEGLA DBL 2550", price: 2199.99 },
      { ean: "4894926471763", name: "NOZ 20.5cm", price: 649.99 },
    ]);
  });

  it("doesn't depend on the other columns: one added before the price, Marža dropped", () => {
    const { rows } = readLeafletPages([[
      item("Sifra", 20, 700), item("EAN", 76, 700), item("Naziv artikla", 165, 700), item("Redovna", 300, 700),
      item("Finalna cena", 360, 700), item("Napomena", 420, 700),
      item("74024", 20, 680), item("8606033882020", 76, 680), item("VOX PEGLA", 165, 680), item("2499.99", 296, 680),
      item("2199.99", 358, 680), item("TV", 420, 680),
    ]]);
    expect(rows).toEqual([{ ean: "8606033882020", name: "VOX PEGLA", price: 2199.99 }]);
  });

  it("reads the next pages, which have no header, with the first page's columns", () => {
    const { rows } = readLeafletPages([
      [...decemberHeader(), ...decemberRow(650, "1", "73256", "4894926471763", "NOZ 20.5cm", "649.99")],
      [...decemberRow(528, "19", "48304", "86002387", "75G CARNEX PAST.RIBLJA SA POV", "84.99")],
    ]);
    expect(rows.map((r) => r.ean)).toEqual(["4894926471763", "86002387"]);
  });

  it("keeps one row per EAN across pages", () => {
    const { rows } = readLeafletPages([
      [...decemberHeader(), ...decemberRow(650, "1", "73256", "4894926471763", "NOZ 20.5cm", "649.99")],
      [...decemberRow(528, "2", "73256", "4894926471763", "NOZ 20.5cm", "649.99")],
    ]);
    expect(rows).toHaveLength(1);
  });

  it("skips a row whose price is zero and keeps the others", () => {
    const { rows } = readLeafletPages([[
      ...octoberHeader(),
      ...octoberRow(650, "1001", "8600005000122", "MAJONEZ 175", "0,00", "25%"),
      ...octoberRow(634, "1002", "8606004251657", "SOK NEKTAR", "185,00"),
    ]]);
    expect(rows.map((r) => r.ean)).toEqual(["8606004251657"]);
  });

  it("reads the period from the first page", () => {
    const { period } = readLeafletPages([[
      item("Jutro Liflet Decembar od 25.11.2026. do 31.12.2026.", 270, 760),
      ...decemberHeader(),
      ...decemberRow(650, "1", "73256", "4894926471763", "NOZ 20.5cm", "649.99"),
    ]]);
    expect(period).toEqual({ name: "Jutro Liflet Decembar", dateFrom: "2026-11-25", dateTo: "2026-12-31" });
  });

  it("names the columns it needs when it can't find them", () => {
    const read = () => readLeafletPages([[item("Šifra", 20, 700), item("Barkod", 76, 700), item("Naziv artikla", 165, 700)]]);
    expect(read).toThrow(/„EAN“, „Naziv artikla“ i „Finalna cena na lifletu“/);
    expect(read).toThrow(expect.objectContaining({ userFacing: true }));
  });

  it("says no article was found when the columns are there but no row is", () => {
    expect(() => readLeafletPages([octoberHeader()])).toThrow(/nijedan artikal nije pronađen/);
  });
});

// The real leaflets, kept out of git (docs/examples/ holds purchase prices):
// read when they are on this machine, skipped otherwise.
const LEAFLETS_DIR = new URL("../docs/examples/lifleti/", import.meta.url);
const leafletFile = (month) =>
  existsSync(LEAFLETS_DIR) && readdirSync(LEAFLETS_DIR).find((name) => name.startsWith(`Jutro liflet ${month} 2026`) && name.endsWith(".pdf"));

const readRealLeaflet = async (fileName) => {
  await import("pdfjs-dist/legacy/build/pdf.worker.mjs"); // pdf.js reads in this thread, as in efakturaPdf.js
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const data = new Uint8Array(readFileSync(new URL(fileName, LEAFLETS_DIR)));
  const task = pdfjs.getDocument({ data, verbosity: 0 });
  try {
    const doc = await task.promise;
    const pages = [];
    for (let n = 1; n <= doc.numPages; n++) pages.push((await (await doc.getPage(n)).getTextContent()).items);
    return readLeafletPages(pages);
  } finally {
    await task.destroy();
  }
};

const byEan = (rows, ean) => rows.find((row) => row.ean === ean);

describe.skipIf(!leafletFile("Okt"))("the October 2026 leaflet (old layout)", () => {
  it("reads all 84 articles and the period", async () => {
    const { rows, period } = await readRealLeaflet(leafletFile("Okt"));
    expect(rows).toHaveLength(84);
    expect(period).toEqual({ name: "Jutro Liflet Avg", dateFrom: "2026-09-25", dateTo: "2026-10-31" });
    expect(byEan(rows, "8606033882020")).toEqual({ ean: "8606033882020", name: "VOX PEGLA DBL 2550", price: 2199.99 });
    expect(byEan(rows, "8601500130109")).toEqual({ ean: "8601500130109", name: "1KG JOGURT KRAVICA GUSTI 2.8%T", price: 159.99 });
    expect(byEan(rows, "8600609002911")).toEqual({ ean: "8600609002911", name: "450G FL SLATKE ROZEN KORE", price: 224.99 });
  });
});

describe.skipIf(!leafletFile("Dec"))("the December 2026 leaflet (Br. column, decimal Marža)", () => {
  it("reads all 78 articles, the wrapped name and the period", async () => {
    const { rows, period } = await readRealLeaflet(leafletFile("Dec"));
    expect(rows).toHaveLength(78);
    expect(period).toEqual({ name: "Jutro Liflet Decembar", dateFrom: "2026-11-25", dateTo: "2026-12-31" });
    expect(byEan(rows, "4894926471763")).toEqual({ ean: "4894926471763", name: "NOZ 20.5cm", price: 649.99 });
    expect(byEan(rows, "8600609005301")).toEqual({ ean: "8600609005301", name: "250G FINE LIFE GAUDA", price: 339.99 });
    expect(byEan(rows, "8712000025649")).toEqual({ ean: "8712000025649", name: "5L HEINEKEN SVETLO PIVO KEG", price: 1999.99 });
    expect(byEan(rows, "4084500981614")).toEqual({ ean: "4084500981614", name: "450 ML FAIRY KAMILICA", price: 179.99 });
    expect(byEan(rows, "4084500981935")).toEqual({ ean: "4084500981935", name: "450 ML FAIRY NAR & CRVENA POMORANDZA", price: 179.99 });
    expect(byEan(rows, "8606003130151")).toEqual({ ean: "8606003130151", name: "750ML AXEL SGRASSO REFILL", price: 259.99 });
  });
});

describe("linesFromTextItems", () => {
  it("joins the items of each line left to right, top line first", () => {
    expect(linesFromTextItems([item("do 31.10.2026", 200, 800), item("Jutro Liflet Avg od 25.09.2026", 10, 801), item("Šifra", 10, 700)])).toEqual([
      "Jutro Liflet Avg od 25.09.2026 do 31.10.2026",
      "Šifra",
    ]);
  });
});

describe("leafletPeriodFromText", () => {
  it("reads the name and the period from the leaflet's first line", () => {
    expect(leafletPeriodFromText("Jutro Liflet Avg od 25.09.2026 do 31.10.2026")).toEqual({
      name: "Jutro Liflet Avg",
      dateFrom: "2026-09-25",
      dateTo: "2026-10-31",
    });
  });

  it("takes single-digit days and months and trailing dots, without a name", () => {
    expect(leafletPeriodFromText("od 1.9.2026. do 30.9.2026.")).toEqual({ name: null, dateFrom: "2026-09-01", dateTo: "2026-09-30" });
  });

  it("finds nothing in other lines or in dates that don't exist", () => {
    expect(leafletPeriodFromText("Šifra EAN Naziv")).toBeNull();
    expect(leafletPeriodFromText("od 31.02.2026 do 10.03.2026")).toBeNull();
  });
});
