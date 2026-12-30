import { fromBufferPromise } from "yauzl";
import { crc32 } from "node:zlib";
import { SaxesParser } from "saxes";
import { parse } from "csv-parse/sync";
import type { Format } from "./templates";

// One visible spreadsheet, literal cells only. Limit the supported XML vocabulary
// to the template so no relationships, styles or hidden formula results are trusted.
const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const relationship = (type: string, path: string) =>
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' +
  rel +
  "/" +
  type +
  '" Target="' +
  path +
  '"/></Relationships>';
const sheet = "xl/worksheets/sheet1.xml";
const parts: Record<string, string> = {
  "[Content_Types].xml":
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
  "_rels/.rels": relationship("officeDocument", "xl/workbook.xml"),
  "xl/workbook.xml":
    '<workbook xmlns="' +
    ns +
    '" xmlns:r="' +
    rel +
    '"><sheets><sheet name="Statement" sheetId="1" r:id="rId1"/></sheets></workbook>',
  "xl/_rels/workbook.xml.rels": relationship("worksheet", "worksheets/sheet1.xml"),
};
export function workbook(rows: string[][]) {
  return {
    ...parts,
    [sheet]:
      '<worksheet xmlns="' +
      ns +
      '"><sheetData>' +
      rows
        .map(
          (row, i) =>
            '<row r="' +
            (i + 1) +
            '">' +
            row
              .map(
                (v, j) =>
                  '<c r="' +
                  String.fromCharCode(65 + j) +
                  (i + 1) +
                  '" t="inlineStr"><is><t>' +
                  v +
                  "</t></is></c>",
              )
              .join("") +
            "</row>",
        )
        .join("") +
      "</sheetData></worksheet>",
  };
}
function check(valid: unknown): asserts valid {
  if (!valid) throw new Error("Unsupported template");
}

// Accept literal cells and shared strings, preserving omitted column positions.
// Never evaluate a formula or follow an OOXML relationship.
function readLiteralSheet(files: Map<string, string>) {
  for (const name of [...Object.keys(parts), sheet]) check(files.has(name));
  const strings: string[] = [];
  const rows: string[][] = [];
  let sheets = 0,
    target = "",
    workbookId = "",
    rootWorkbook = false;
  for (const [name, xml] of [...files].sort(
    ([a], [b]) => Number(a === sheet) - Number(b === sheet),
  )) {
    const parser = new SaxesParser();
    const stack: string[] = [];
    let value = "",
      type = "",
      col = -1,
      rowIndex = 0,
      count = 0;
    parser.on("opentag", ({ name: tag, attributes: a }) => {
      check(++count <= 6000 && stack.length < 32);
      const parent = stack.at(-1);
      stack.push(tag);
      if (name.endsWith(".rels") && tag === "Relationship") {
        const path = a.Target?.replace(/^\//, "");
        check(
          path &&
            !path.includes("..") &&
            !path.includes(":") &&
            !path.includes("\\") &&
            !a.TargetMode,
        );
        if (name === "_rels/.rels" && path === "xl/workbook.xml") rootWorkbook = true;
        if (
          name === "xl/_rels/workbook.xml.rels" &&
          (path === "worksheets/sheet1.xml" || path === sheet)
        ) {
          check(!target && a.Id);
          target = a.Id;
        }
      }
      if (name === "xl/workbook.xml") {
        check(!["externalReferences", "definedName", "externalReference"].includes(tag));
        if (tag === "workbookPr") check(!a.date1904 || ["0", "false"].includes(a.date1904));
        if (tag === "sheet") {
          check(++sheets === 1 && (!a.state || a.state === "visible") && a["r:id"]);
          workbookId = a["r:id"];
        }
      }
      if (name === "xl/sharedStrings.xml") {
        check(["sst", "si", "t"].includes(tag));
        if (tag === "si") value = "";
        if (tag === "t") check(parent === "si");
      }
      if (name !== sheet) return;
      check(
        !/^(?:f|formula|formula1|formula2|mergeCell|hyperlink|drawing|oleObject|autoFilter|extLst|conditionalFormatting|legacyDrawing|tablePart)$/.test(
          tag,
        ),
      );
      check(!a.hidden || ["0", "false"].includes(a.hidden));
      if (tag === "row") {
        check(
          parent === "sheetData" &&
            rows.length < 150 &&
            Number(a.r) > rowIndex &&
            Number(a.r) <= 10000 &&
            a.ht !== "0",
        );
        rowIndex = Number(a.r);
        rows.push([]);
        col = -1;
      } else if (tag === "c") {
        const coord = /^([A-L])([1-9]\d*)$/.exec(a.r ?? "");
        check(
          parent === "row" &&
            coord &&
            Number(coord[2]) === rowIndex &&
            coord[1]!.charCodeAt(0) - 65 > col,
        );
        col = coord[1]!.charCodeAt(0) - 65;
        type = a.t ?? "n";
        check(["n", "s", "inlineStr", "d"].includes(type));
        value = "";
      } else if (parent === "c") check(tag === (type === "inlineStr" ? "is" : "v"));
      else if (parent === "is") check(tag === "t");
      else if (parent === "row" || parent === "sheetData" || parent === "v" || parent === "t")
        check(false);
    });
    parser.on("text", (text) => {
      if (
        (name === sheet || name === "xl/sharedStrings.xml") &&
        (stack.at(-1) === "t" || stack.at(-1) === "v")
      ) {
        value += text;
        check(value.length <= 200);
      }
    });
    parser.on("closetag", ({ name: tag }) => {
      stack.pop();
      if (name === "xl/sharedStrings.xml" && tag === "si") {
        check(strings.length < 1500);
        strings.push(value);
      }
      if (name === sheet && tag === "c") {
        const row = rows.at(-1)!;
        while (row.length < col) row.push("");
        if (type === "s") {
          check(/^\d{1,4}$/.test(value) && Number(value) < strings.length);
          value = strings[Number(value)]!;
        } else if (type === "n") check(!value || /^\d{1,16}(?:\.\d{1,8})?$/.test(value));
        row.push(value);
      }
    });
    parser.write(xml).close();
  }
  check(sheets === 1 && workbookId === target && rootWorkbook);
  return rows;
}
export async function spreadsheet(bytes: Buffer, native = false) {
  const zip = await fromBufferPromise(bytes, { strictFileNames: true, lazyEntries: true });
  try {
    const files = new Map<string, string>();
    let remaining = 128 * 1024;
    let offset = 0;
    let directorySize = 0;
    check(zip.entryCount >= 5 && zip.entryCount <= (native ? 12 : 5) && !zip.comment);
    for await (const item of zip.eachEntry()) {
      const name = item.fileName;
      check(
        (name === sheet ||
          Object.hasOwn(parts, name) ||
          (native &&
            [
              "xl/sharedStrings.xml",
              "xl/styles.xml",
              "xl/theme/theme1.xml",
              "docProps/app.xml",
              "docProps/core.xml",
            ].includes(name))) &&
          !files.has(name) &&
          !item.isEncrypted() &&
          item.uncompressedSize <= remaining,
      );
      const local = await zip.readLocalFileHeaderPromise(item, { minimal: false });
      check(
        item.relativeOffsetOfLocalHeader === offset &&
          local.fileName.equals(Buffer.from(name)) &&
          !local.extraFieldLength &&
          !item.extraFieldLength &&
          !item.fileCommentLength &&
          local.generalPurposeBitFlag === item.generalPurposeBitFlag &&
          local.compressionMethod === item.compressionMethod &&
          local.crc32 === item.crc32 &&
          local.compressedSize === item.compressedSize &&
          local.uncompressedSize === item.uncompressedSize,
      );
      offset = local.fileDataStart + item.compressedSize;
      directorySize += 46 + item.fileNameLength;
      const chunks: Buffer[] = [];
      const stream = await zip.openReadStreamPromise(item);
      for await (const chunk of stream) {
        remaining -= chunk.length;
        check(remaining >= 0);
        chunks.push(chunk);
      }
      const data = Buffer.concat(chunks);
      check(crc32(data) === item.crc32);
      const xml = new TextDecoder("utf8", { fatal: true }).decode(data);
      if (native) check(!/<!|<\?(?!xml\s)|TargetMode\s*=|\b(?:javascript|file):/i.test(xml));
      else check((name === sheet || parts[name] === xml) && !/[!&?]/.test(xml));
      files.set(name, xml);
    }
    check(
      offset + directorySize + 22 === bytes.length &&
        bytes.readUInt32LE(bytes.length - 6) === offset,
    );
    const xml = files.get(sheet);
    if (native) return readLiteralSheet(files);
    check(xml && files.size === 5);
    const rows: string[][] = [];
    const parser = new SaxesParser();
    parser.on("opentag", (tag) => {
      check(["worksheet", "sheetData", "row", "c", "is", "t"].includes(tag.name));
      if (tag.name === "row") {
        check(rows.length < 102);
        rows.push([]);
      }
    });
    parser.on("text", (v) => {
      const row = rows.at(-1);
      check(row && row.length < 8 && /^[a-zA-Z0-9 ./-]{1,48}$/.test(v));
      row.push(v);
    });
    parser.write(xml).close();
    check(workbook(rows)[sheet] === xml);
    return rows;
  } finally {
    zip.close();
  }
}

// Canonical ASCII text PDF with verified offsets, font, stream and page tree.
export function pdf(lines: string[]) {
  const stream =
    "BT\n/F1 8 Tf\n28 800 Td\n18 TL\n" +
    lines.map((line) => "(" + line + ") Tj T*\n").join("") +
    "ET\n";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Length " + stream.length + " >>\nstream\n" + stream + "endstream",
  ];
  let file = "%PDF-1.4\n";
  let index = "xref\n0 6\n0000000000 65535 f \n";
  objects.forEach((o, i) => {
    index += String(file.length).padStart(10, "0") + " 00000 n \n";
    file += i + 1 + " 0 obj\n" + o + "\nendobj\n";
  });
  return (
    file + index + "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n" + file.length + "\n%%EOF\n"
  );
}
// csv-parse's record length excludes separators. Bound empty columns before
// allocating fields and count only unquoted separators and newlines.
export function boundedCsv(text: string, rows: number) {
  let quoted = false,
    fields = 1,
    lines = 1;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') quoted = !quoted;
    if (quoted) continue;
    if (c === ",") check(++fields <= 32);
    if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      fields = 1;
      if (i + 1 < text.length) check(++lines <= rows);
    }
  }
  check(!quoted);
  return text;
}
export async function readRows(bytes: Buffer, format: Format): Promise<string[][]> {
  if (format === "xlsx") return spreadsheet(bytes);
  const text = new TextDecoder("utf8", { fatal: true }).decode(bytes);
  if (format === "pdf") {
    const lines = Array.from(
      text.matchAll(/^\(([A-Za-z0-9 .,\-/]{1,110})\) Tj T\*$/gm),
      (m) => m[1]!,
    );
    check(lines.length <= 40 && bytes.equals(Buffer.from(pdf(lines))));
    return lines.map((line) => line.split(","));
  }
  check(/^[A-Za-z0-9 .,"/\r\n-]+$/.test(text));
  boundedCsv(text, 103);
  return parse(text, { relax_column_count: true, max_record_size: 300 });
}
