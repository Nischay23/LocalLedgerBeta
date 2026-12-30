import { parse } from "csv-parse/browser/esm/sync";
import { navValue } from "./nav";
import { security, type BrokerInput } from "./broker";

export const fields = {
  isin: ["isin", "isin code", "isin number"],
  name: [
    "symbol",
    "trading symbol",
    "stock",
    "stock name",
    "company",
    "company name",
    "scrip name",
    "instrument",
    "security name",
    "name",
  ],
  units: [
    "qty",
    "quantity",
    "holding quantity",
    "quantity held",
    "total quantity",
    "units",
    "closing quantity",
    "qty held",
  ],
  price: [
    "ltp",
    "closing price",
    "close price",
    "current price",
    "market price",
    "last traded price",
    "price",
  ],
  value: ["current value", "market value", "closing value", "current market value", "valuation"],
};
export type Column = keyof typeof fields;
export const columns = Object.keys(fields) as Column[];
export type Mapping = Record<Column, number>;
export function readHoldings(bytes: ArrayBuffer) {
  if (!bytes.byteLength || bytes.byteLength > 512 * 1024) throw Error();
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  if (text.includes("\0")) throw Error();
  const data: string[][] = parse(text, {
    skip_empty_lines: true,
    bom: true,
    trim: true,
    max_record_size: 8192,
    to: 202,
  });
  const headers = data.shift();
  if (
    !headers ||
    headers.length < 4 ||
    headers.length > 60 ||
    !data.length ||
    data.length > 200 ||
    headers.some((h) => !h || h.length > 70 || /[\r\n]|^[=+@-]|\d{6}/.test(h)) ||
    data.some((row) => row.length !== headers.length)
  )
    throw Error();
  const normalized = headers.map((h) =>
    h
      .toLowerCase()
      .replace(/[._]/g, " ")
      .replace(/(?:\s+|\()(?:₹|inr|rs)\)?\s*$/, "")
      .trim()
      .replace(/\s+/g, " "),
  );
  if (new Set(normalized).size !== headers.length) throw Error();
  const mapping = Object.fromEntries(
    columns.map((key) => {
      const matches = normalized.flatMap((h, i) => (fields[key].includes(h) ? [i] : []));
      return [key, matches.length === 1 ? matches[0] : -1];
    }),
  ) as Mapping;
  return { headers, data, mapping };
}

function numeric(s: string) {
  const value = s.trim().replace(/^(?:₹|INR)\s*/i, "");
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3})(?:\.\d{1,6})?$/.test(value))
    throw Error();
  return value.replaceAll(",", "");
}
export function mapHoldings(file: ReturnType<typeof readHoldings>, m: Mapping) {
  const selected = columns.map((k) => m[k]).filter((i) => i !== -1);
  if (
    m.isin < 0 ||
    m.name < 0 ||
    m.units < 0 ||
    (m.price < 0 && m.value < 0) ||
    new Set(selected).size !== selected.length ||
    selected.some((i) => !Number.isInteger(i) || i < 0 || i >= file.headers.length)
  )
    return {
      error:
        "Choose distinct columns for ISIN, security, quantity and either price or market value.",
    };
  const positions: BrokerInput["positions"] = [];
  const seen = new Set<string>();
  for (const [i, row] of file.data.entries()) {
    try {
      const isin = row[m.isin]!.trim().toUpperCase(),
        name = row[m.name]!.trim();
      const units = numeric(row[m.units]!).replace(/\.0+$/, "");
      const price = m.price === -1 ? undefined : numeric(row[m.price]!);
      const value =
        m.value === -1
          ? navValue(units, price!)
          : numeric(row[m.value]!).replace(
              /^(\d+)(?:\.(\d{1,2}))?$/,
              (_, w: string, f?: string) => w + "." + (f ?? "").padEnd(2, "0"),
            );
      const result = security.safeParse({ isin, name, units, value, ...(price ? { price } : {}) });
      if (!result.success) throw Error();
      if (seen.has(isin))
        return { error: "Row " + (i + 2) + " repeats an ISIN. Consolidate each security once." };
      positions.push(result.data);
      seen.add(isin);
    } catch {
      return {
        error:
          "Row " +
          (i + 2) +
          " needs review. Check the ISIN, name, whole units and INR amounts. Price × units must match the stated value to the paise.",
      };
    }
  }
  return { positions };
}
