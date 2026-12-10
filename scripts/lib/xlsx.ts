/**
 * Minimal, dependency-free .xlsx reader for one-off import scripts.
 * Reads cell values (shared strings, inline strings, numbers) - no formulas, styles or dates
 * (Excel dates arrive as serial numbers; see excelDate()). Good enough for Google Sheets exports.
 */
import { readFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";

export type Cell = string | number | null;
export type Sheet = Cell[][];

function unzip(buf: Buffer): Map<string, Buffer> {
  // End of central directory: scan back from the end for its signature
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("Not a zip/xlsx file");
  const entries = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = new Map<string, Buffer>();
  for (let n = 0; n < entries; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("Bad zip central directory");
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + compSize);
    if (method === 0) out.set(name, raw);
    else if (method === 8) out.set(name, inflateRawSync(raw));
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) => {
    const k = e.toLowerCase();
    if (k === "amp") return "&";
    if (k === "lt") return "<";
    if (k === "gt") return ">";
    if (k === "quot") return '"';
    if (k === "apos") return "'";
    return String.fromCodePoint(k.startsWith("#x") ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10));
  });

const textOf = (xml: string) =>
  decode([...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "").matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(""));

const colIndex = (letters: string) => [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

export function readXlsx(path: string): Map<string, Sheet> {
  const files = unzip(readFileSync(path));
  const str = (name: string) => files.get(name)?.toString("utf8") ?? "";

  const shared = [...str("xl/sharedStrings.xml").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1]));
  const rels = new Map(
    [...str("xl/_rels/workbook.xml.rels").matchAll(/<Relationship\b[^>]*?Id="([^"]+)"[^>]*?Target="([^"]+)"/g)].map((m) => [m[1], m[2]]),
  );

  const sheets = new Map<string, Sheet>();
  for (const m of str("xl/workbook.xml").matchAll(/<sheet\b[^>]*?name="([^"]+)"[^>]*?r:id="([^"]+)"/g)) {
    const target = (rels.get(m[2]) ?? "").replace(/^\//, "");
    const xml = str(target.startsWith("xl/") ? target : `xl/${target}`);
    const rows: Sheet = [];
    for (const c of xml.matchAll(/<c\b r="([A-Z]+)(\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const [, col, rowNo, attrs, inner = ""] = c;
      const type = /\bt="([^"]+)"/.exec(attrs)?.[1];
      const v = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1];
      let value: Cell = null;
      if (type === "s" && v != null) value = shared[Number(v)] ?? null;
      else if (type === "inlineStr") value = textOf(inner);
      else if (type === "str" || type === "e") value = v != null ? decode(v) : null;
      else if (v != null) value = Number.isFinite(Number(v)) ? Number(v) : decode(v);
      if (value === "") value = null;
      const r = Number(rowNo) - 1;
      (rows[r] ??= [])[colIndex(col)] = value;
    }
    for (let i = 0; i < rows.length; i++) rows[i] ??= [];
    sheets.set(decode(m[1]), rows);
  }
  return sheets;
}

/** Excel serial day number to ISO date (1900 date system, as Google Sheets exports). */
export function excelDate(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 20_000 || serial > 80_000) return null;
  return new Date(Math.round((serial - 25_569) * 86_400_000)).toISOString().slice(0, 10);
}
