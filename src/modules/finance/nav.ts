import { isDate } from "@/lib/dates";
import { divRound } from "@/lib/money";

const months = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
export const navHeader =
  "Scheme Code;ISIN Div Payout/ ISIN Growth;ISIN Div Reinvestment;Scheme Name;Net Asset Value;Date";

// Select only one exact scheme. Report headings and unrelated schemes never leave the browser.
export function selectNav(text: string, code: string, today: string, previous = "") {
  if (text.length > 8 * 1024 * 1024 || !/^[1-9]\d{5}$/.test(code) || text.includes("\0"))
    return null;
  const rows = text.replace(/^\uFEFF/, "").split(/\r?\n/, 100001);
  if (rows.length > 100000 || rows.shift()?.trim() !== navHeader) return null;
  let chosen: string | null = null;
  for (const raw of rows) {
    const line = raw.trim();
    if (line.slice(0, 6) !== code || line.split(";", 1)[0]?.trim() !== code) continue;
    const parsed = parseNavRow(line, today);
    if (chosen || !parsed || parsed.schemeCode !== code || parsed.asOf < previous) return null;
    chosen = line;
  }
  return chosen;
}
const positive = (s: string) => /^(0|[1-9]\d{0,8})(\.\d{1,6})?$/.test(s) && /[1-9]/.test(s);
function millionths(s: string) {
  const [whole, fraction = ""] = s.split(".");
  return BigInt(whole + fraction.padEnd(6, "0"));
}

// Multiply at source precision and round once at the position level.
export function navValue(units: string, nav: string) {
  if (!positive(units) || !positive(nav)) return null;
  const paise = divRound(millionths(units) * millionths(nav), 10_000_000_000n);
  if (paise <= 0n || paise > 99_999_999_999n) return null;
  return String(paise / 100n) + "." + String(paise % 100n).padStart(2, "0");
}

// Only the public price fields survive preview. Never send pasted lines to the server.
export function parseNavRow(text: string, today: string) {
  if (text.length > 320 || /[\r\n]/.test(text)) return null;
  const fields = text.split(";");
  if (fields.length !== 6) return null;
  const [schemeCode = "", growth = "", reinvestment = "", scheme = "", nav = "", stamp = ""] =
    fields;
  const isin = /^(?:-|IN[A-Z0-9]{9}\d)$/;
  if (
    !/^[1-9]\d{5}$/.test(schemeCode) ||
    !isin.test(growth) ||
    !isin.test(reinvestment) ||
    !positive(nav) ||
    !/^[A-Za-z][A-Za-z0-9 &()./-]{1,149}$/.test(scheme) ||
    /\b(?:otp|pin|cvv|passcode|token|password)\b|\d{6}/i.test(scheme) ||
    !/^\d\d-[A-Z][a-z]{2}-\d{4}$/.test(stamp)
  )
    return null;
  const [day, month, year] = stamp.split("-");
  const asOf = [year, String(months.indexOf(month!) + 1).padStart(2, "0"), day].join("-");
  if (!isDate(asOf) || asOf > today) return null;
  return { schemeCode, nav, asOf, scheme };
}
