import { inflateSync } from "node:zlib";
import type { Line } from "./native";
function guard(ok: unknown): asserts ok {
  if (!ok) throw Error("Unsupported PDF");
}

// Narrow passive PDF subset. Walk a single classic xref and page tree. Do not
// search arbitrary file bytes for transactions or execute any document actions.
export function pdfLines(bytes: Buffer): Line[] {
  const file = bytes.toString("latin1");
  const tail = /startxref\s+(\d{1,6})\s+%%EOF\s*$/.exec(file);
  guard(/^%PDF-1\.[3-7]\r?\n/.test(file) && tail);
  const offset = Number(tail[1]);
  const trailer =
    /^xref\s+0\s+(\d{1,3})\s+([\s\d nf]+)trailer\s*<<\s*\/Size\s+(\d+)\s+\/Root\s+(\d+) 0 R\s*>>\s*$/.exec(
      file.slice(offset, tail.index),
    );
  guard(trailer && trailer[1] === trailer[3] && Number(trailer[1]) <= 64);
  const entries = trailer[2]!.trim().split(/\s*\r?\n/);
  guard(entries.length === Number(trailer[1]) && entries.shift() === "0000000000 65535 f");
  const refs = entries
    .map((entry, i) => {
      guard(/^\d{10} 00000 n$/.test(entry));
      return { id: i + 1, start: Number(entry.slice(0, 10)) };
    })
    .sort((a, b) => a.start - b.start);
  guard(
    refs.length &&
      /^%PDF-1\.[3-7]\r?\n(?:%[\x80-\xff]+\r?\n)?$/.test(file.slice(0, refs[0]!.start)),
  );
  const objects = new Map<number, string>();
  refs.forEach(({ id, start }, i) => {
    const part = file.slice(start, refs[i + 1]?.start ?? offset);
    guard(part.startsWith(id + " 0 obj") && /endobj\s*$/.test(part));
    const body = part
      .slice((id + " 0 obj").length)
      .replace(/endobj\s*$/, "")
      .trim();
    guard(body.startsWith("<<"));
    objects.set(id, body);
  });
  const used = new Set<number>();
  function dictionary(id: number) {
    const obj = objects.get(id);
    guard(obj && obj.endsWith(">>") && !/[^A-Za-z0-9\s./<>\[\]-]/.test(obj));
    used.add(id);
    return obj;
  }
  const root = dictionary(Number(trailer[4]));
  guard(/^<<\s*\/Type\s*\/Catalog\s*\/Pages\s+\d+ 0 R\s*>>$/.test(root));
  const treeId = Number(/\/Pages\s+(\d+)/.exec(root)![1]);
  const tree = dictionary(treeId);
  guard(/^<<\s*\/Type\s*\/Pages\s*\/Count\s+\d+\s*\/Kids\s*\[[\dR\s]+\]\s*>>$/.test(tree));
  const pages = Array.from(tree.matchAll(/(\d+) 0 R/g), (m) => Number(m[1]));
  guard(
    pages.length > 0 &&
      pages.length <= 10 &&
      new Set(pages).size === pages.length &&
      pages.length === Number(/\/Count\s+(\d+)/.exec(tree)![1]),
  );
  let budget = 256 * 1024;
  const output: Line[] = [];
  for (const [i, id] of pages.entries()) {
    const page = dictionary(id);
    guard(
      /\/Type\s*\/Page\b/.test(page) && Number(/\/Parent\s+(\d+) 0 R/.exec(page)?.[1]) === treeId,
    );
    guard(
      !page
        .replace(/\/(?:Type|Page|Parent|Contents|MediaBox|Resources|Font|F\d+)\b/g, "")
        .includes("/"),
    );
    const fonts = new Set<string>();
    for (const m of page.matchAll(/\/(F\d+)\s+(\d+) 0 R/g)) {
      const font = dictionary(Number(m[2]));
      guard(
        /^<<\s*\/Type\s*\/Font\s*\/Subtype\s*\/Type1\s*\/BaseFont\s*\/(?:Helvetica|Courier)(?:-Bold)?(?:\s*\/Encoding\s*\/WinAnsiEncoding)?\s*>>$/.test(
          font,
        ),
      );
      fonts.add(m[1]!);
    }
    const streamId = Number(/\/Contents\s+(\d+) 0 R/.exec(page)?.[1]);
    const body = objects.get(streamId);
    guard(body && !used.has(streamId));
    used.add(streamId);
    const head =
      /^<<\s*(?:\/Filter\s*\/FlateDecode\s*)?\/Length\s+(\d+)\s*(?:\/Filter\s*\/FlateDecode\s*)?>>\s*stream\r?\n/.exec(
        body,
      );
    guard(head);
    const end = head[0].length + Number(head[1]);
    guard(/^\r?\n?endstream$/.test(body.slice(end)) && budget > 0);
    const data = Buffer.from(body.slice(head[0].length, end), "latin1");
    const raw = head[0].includes("FlateDecode")
      ? inflateSync(data, { maxOutputLength: budget })
      : data;
    budget -= raw.length;
    guard(budget >= 0);
    const lines = readText(raw.toString("latin1"), fonts, i + 1);
    guard(lines.length && output.length + lines.length <= 150);
    output.push(...lines);
  }
  guard(used.size === objects.size);
  return output;
}

// Decode one positioned cell only. Large kerning offsets may hide additional
// columns and cannot be joined without guessing the financial meaning.
function decodeCell(value: string) {
  const array = value.startsWith("[");
  const input = array ? value.slice(1, -1).trim() : value;
  const part =
    /\s*(?:\(((?:[^\\()\r\n]|\\(?:[\\()]|[0-7]{3})){0,600})\)|<([a-fA-F0-9]{2,1200})>|(-?\d{1,3}(?:\.\d{1,4})?))/y;
  let output = "",
    count = 0;
  while (part.lastIndex < input.length) {
    const m = part.exec(input);
    guard(m && ++count <= 120);
    if (m[1] !== undefined)
      output += m[1].replace(/\\([\\()]|[0-7]{3})/g, (_, s: string) =>
        s.length === 1 ? s : String.fromCharCode(parseInt(s, 8)),
      );
    else if (m[2]) {
      guard(m[2].length % 2 === 0);
      output += Buffer.from(m[2], "hex").toString("latin1");
    } else guard(array && Math.abs(Number(m[3])) <= 90);
  }
  guard(/^[ -~]{1,600}$/.test(output));
  return output.trim();
}

function readText(text: string, fonts: Set<string>, page: number) {
  const groups = new Map<number, { x: number; text: string }[]>();
  const states: { font: boolean; leading: number }[] = [];
  // Accept graphics save/restore and an identity page matrix only. A real
  // transformation would invalidate column matching and reading order.
  const graphics =
    /\s*(q|Q|1(?:\.0+)?\s+0(?:\.0+)?\s+0(?:\.0+)?\s+1(?:\.0+)?\s+0(?:\.0+)?\s+0(?:\.0+)?\s+cm)(?=\s|$)/y;
  let x = 0,
    y = 0,
    leading = 0,
    inside = false,
    font = false,
    steps = 0;
  const token =
    /\s*(?:(BT|ET|T\*)|\/(F\d+)\s+[\d.]+\s+Tf|([-\d.]+)\s+TL|(?:1 0 0 1 )?([-\d.]+)\s+([-\d.]+)\s+(Td|Tm)|(\((?:[^\\()\r\n]|\\(?:[\\()]|[0-7]{3})){1,600}\)|<[a-fA-F0-9]{2,1200}>)\s*Tj|(\[[^\[\]]{1,2400}\])\s*TJ)/y;
  const input = text.trim();
  while (token.lastIndex < input.length) {
    if (!inside) {
      graphics.lastIndex = token.lastIndex;
      const command = graphics.exec(input);
      if (command) {
        guard(++steps < 4000);
        if (command[1] === "q") {
          guard(states.length < 16);
          states.push({ font, leading });
        } else if (command[1] === "Q") {
          const state = states.pop();
          guard(state);
          ({ font, leading } = state);
        }
        token.lastIndex = graphics.lastIndex;
        continue;
      }
    }
    const m = token.exec(input);
    guard(m && ++steps < 4000);
    if (m[1] === "BT") {
      guard(!inside);
      inside = true;
      x = y = 0;
      continue;
    }
    guard(inside);
    if (m[1] === "ET") {
      inside = false;
      continue;
    }
    if (m[1] === "T*") {
      guard(leading > 0);
      y -= leading;
      continue;
    }
    if (m[2]) {
      guard(fonts.has(m[2]));
      font = true;
      continue;
    }
    if (m[3]) {
      leading = Number(m[3]);
      continue;
    }
    if (m[6]) {
      x = (m[6] === "Tm" ? 0 : x) + Number(m[4]);
      y = (m[6] === "Tm" ? 0 : y) + Number(m[5]);
      continue;
    }
    guard(font && x >= 0 && y >= 0 && x < 5000 && y < 5000);
    const key = Math.round(y);
    const cells = groups.get(key) ?? [];
    guard(cells.length < 12 && !cells.some((c) => c.x === x));
    cells.push({ x, text: decodeCell(m[7] ?? m[8]!) });
    groups.set(key, cells);
  }
  guard(!inside && !states.length);
  return [...groups]
    .sort(([a], [b]) => b - a)
    .map(([, group], i) => {
      group.sort((a, b) => a.x - b.x);
      if (group.length === 1)
        return { page, line: i + 1, cells: group[0]!.text.split(/\s*\|\s*|\s{2,}/) };
      return { page, line: i + 1, cells: group.map((c) => c.text), x: group.map((c) => c.x) };
    });
}
