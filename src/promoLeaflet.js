import { supabase } from "./supabaseClient.js";
import { barcodeCandidates } from "./lib/products.js";

const ROW_Y_TOLERANCE = 3;

// Items within ROW_Y_TOLERANCE of one another are one line: lines top to
// bottom, each line's items left to right (x, y = where an item starts).
const pageLines = (items) => {
  const sorted = items
    .filter((item) => item.str?.trim())
    .map((item) => ({ str: item.str, x: item.transform[4], y: item.transform[5] }))
    .sort((a, b) => b.y - a.y || a.x - b.x);

  const lines = [];
  for (const item of sorted) {
    const line = lines[lines.length - 1];
    if (line && Math.abs(line.y - item.y) <= ROW_Y_TOLERANCE) line.items.push(item);
    else lines.push({ y: item.y, items: [item] });
  }
  for (const line of lines) line.items.sort((a, b) => a.x - b.x);
  return lines;
};

const joinText = (items) =>
  items
    .map((item) => item.str)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();

// The text of each line, top to bottom.
export const linesFromTextItems = (items) => pageLines(items).map((line) => joinText(line.items));

// The leaflet is a table; the import reads three of its columns, found by
// their header text, so the other columns may come and go or move (the
// December 2026 leaflet added "Br." in front and decimals to Marža).
const HEADERS = { ean: /^EAN\b/i, name: /^Naziv\b/i, price: /^Finalna\b/i }; // "Finalna cena na lifletu" spans three lines
const EAN = /^\d{8,14}$/;
const PRICE = /^\d+[.,]\d{2}$/;
// How far an item may start from its column's header and still be in it:
// numbers are right-aligned, so a longer price starts left of its header.
const COLUMN_SLACK = 15;
// A name too long for its cell is wrapped onto lines just above and below its
// row (±7.5 pt in the December 2026 leaflet, whose rows are 16.4 pt apart).
const WRAP_MAX_GAP = 12;

// The three columns' x, from a page that has the header; null on a page without it.
const columnsFromLines = (lines) => {
  const anchors = {};
  for (const line of lines)
    for (const item of line.items)
      for (const [key, header] of Object.entries(HEADERS)) if (!anchors[key] && header.test(item.str.trim())) anchors[key] = item;
  if (!anchors.ean || !anchors.name || !anchors.price) return null;

  const ys = Object.values(anchors).map((anchor) => anchor.y);
  const top = Math.max(...ys) + ROW_Y_TOLERANCE;
  const bottom = Math.min(...ys) - ROW_Y_TOLERANCE;
  // The name ends where the next column's header starts.
  const nextHeader = Math.min(
    ...lines
      .filter((line) => line.y <= top && line.y >= bottom)
      .flatMap((line) => line.items)
      .map((item) => item.x)
      .filter((x) => x > anchors.name.x + COLUMN_SLACK)
  );
  return { ean: anchors.ean.x, name: anchors.name.x, nameEnd: nextHeader - COLUMN_SLACK, price: anchors.price.x, headerBottom: bottom };
};

// The item that matches `pattern` and starts closest to column x, if one is close enough.
const inColumn = (items, x, pattern) =>
  items
    .filter((item) => pattern.test(item.str.trim()) && Math.abs(item.x - x) <= COLUMN_SLACK)
    .sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x))[0];

// Where a wrapped name piece goes: among the rows close enough, one whose own
// line has no name (its name was wrapped around it), then the nearest.
const rowForPiece = (rows, piece) =>
  rows
    .filter((row) => Math.abs(row.y - piece.y) <= WRAP_MAX_GAP)
    .sort((a, b) => (a.names.length > 0) - (b.names.length > 0) || Math.abs(a.y - piece.y) - Math.abs(b.y - piece.y))[0];

// Article rows: a line with an EAN and a price in their columns. Name pieces
// on lines without them are a wrapped name and go to their row.
const rowsFromLines = (lines, columns) => {
  const isName = (item) => item.x >= columns.name - COLUMN_SLACK && item.x < columns.nameEnd;
  const rows = [];
  const loose = [];
  for (const line of lines) {
    const ean = inColumn(line.items, columns.ean, EAN);
    const price = inColumn(line.items, columns.price, PRICE);
    const names = line.items.filter((item) => item !== ean && item !== price && isName(item)).map((item) => ({ ...item, lineY: line.y }));
    if (ean && price) rows.push({ y: line.y, ean: ean.str.trim(), price: parseFloat(price.str.replace(",", ".")), names });
    else loose.push(...names);
  }
  // decided on each row's own line, before any piece is added
  const targets = loose.map((piece) => rowForPiece(rows, piece));
  loose.forEach((piece, i) => targets[i]?.names.push(piece));
  return rows
    .filter((row) => row.price > 0) // a 0,00 row would refuse the whole import (promo_price > 0)
    .map((row) => ({ ean: row.ean, name: joinText(row.names.sort((a, b) => b.lineY - a.lineY || a.x - b.x)), price: row.price }));
};

// "Jutro Liflet Avg od 25.09.2026 do 31.10.2026" — the leaflet's one dated
// line on its first page: the name, then the promotion's first and last day.
const LEAFLET_PERIOD = /^(.*?)\s*\bod\s+(\d{1,2})\.(\d{1,2})\.(\d{4})\.?\s+do\s+(\d{1,2})\.(\d{1,2})\.(\d{4})\.?/i;

const isoDate = (day, month, year) => {
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  if (date.getUTCDate() !== Number(day) || date.getUTCMonth() !== Number(month) - 1) return null; // 31.02. doesn't exist
  return date.toISOString().slice(0, 10);
};

export const leafletPeriodFromText = (text) => {
  const match = LEAFLET_PERIOD.exec(text.trim());
  if (!match) return null;
  const dateFrom = isoDate(match[2], match[3], match[4]);
  const dateTo = isoDate(match[5], match[6], match[7]);
  if (!dateFrom || !dateTo) return null;
  return { name: match[1].trim() || null, dateFrom, dateTo };
};

const userFacingError = (message) => Object.assign(new Error(message), { userFacing: true });

// The leaflet from its pages' text items: the articles (one per EAN) and the
// period from the first page. The header is on the first page only, so later
// pages are read with the columns found last.
export const readLeafletPages = (pages) => {
  const byEan = new Map();
  let columns = null;
  for (const items of pages) {
    const lines = pageLines(items);
    const header = columnsFromLines(lines);
    if (header) columns = header;
    if (!columns) continue;
    const body = header ? lines.filter((line) => line.y < header.headerBottom) : lines;
    for (const row of rowsFromLines(body, columns)) byEan.set(row.ean, row);
  }
  if (!columns) {
    throw userFacingError("Ovaj PDF ne liči na akcijski liflet — nema kolona „EAN“, „Naziv artikla“ i „Finalna cena na lifletu“.");
  }
  if (byEan.size === 0) {
    throw userFacingError("Ovaj PDF ne liči na akcijski liflet — nijedan artikal nije pronađen.");
  }
  const period = linesFromTextItems(pages[0]).map(leafletPeriodFromText).find(Boolean) ?? null;
  return { rows: [...byEan.values()], period };
};

export const parseLeafletPdf = async (arrayBuffer, onProgress) => {
  const pdfjs = await import("pdfjs-dist");
  const { default: workerUrl } = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

  const loadingTask = pdfjs.getDocument({ data: arrayBuffer });
  const doc = await loadingTask.promise;
  try {
    const pages = [];
    for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber++) {
      onProgress?.(pageNumber, doc.numPages);
      const page = await doc.getPage(pageNumber);
      pages.push((await page.getTextContent()).items);
    }
    return readLeafletPages(pages);
  } finally {
    await loadingTask.destroy();
  }
};

// Batched so a long leaflet doesn't produce an over-long request URL.
const LOOKUP_BATCH = 100;

export const matchLeafletRows = async (rows) => {
  const candidates = [...new Set(rows.flatMap((row) => barcodeCandidates(row.ean)))];
  const byBarcode = new Map();
  for (let i = 0; i < candidates.length; i += LOOKUP_BATCH) {
    const { data, error } = await supabase
      .from("products")
      .select("barcode, name, price")
      .in("barcode", candidates.slice(i, i + LOOKUP_BATCH));
    if (error) throw error;
    for (const product of data) byBarcode.set(product.barcode, product);
  }
  return rows.map((row) => ({
    ...row,
    existing: barcodeCandidates(row.ean).map((code) => byBarcode.get(code)).find(Boolean) ?? null,
  }));
};
