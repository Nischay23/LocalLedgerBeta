import { isDate } from "@/lib/dates";
import { divRound } from "@/lib/money";
import { xirr, percent, type Flow } from "../portfolio/returns";
import { navValue } from "./nav";

const quantity = /^(0|[1-9]\d{0,8})(\.\d{1,6})?$/;
const cash = /^(0|[1-9]\d{0,8})(\.\d{1,2})?$/;
function scaled(s: string, n: number) {
  const [whole, frac = ""] = s.split(".");
  return BigInt(whole + frac.padEnd(n, "0"));
}
function display(p: bigint) {
  const magnitude = p < 0n ? -p : p;
  return (
    (p < 0n ? "-" : "") + String(magnitude / 100n) + "." + String(magnitude % 100n).padStart(2, "0")
  );
}
export type Mark = {
  asset: string;
  asOf: string;
  value: string | null;
  schemeCode?: string;
  fundUnits?: string;
  nav?: string;
  activity?: string;
};
// One mapped instrument per register entry. Cash legs describe investment
// performance only. Never project them a second time into bank activity.
export function replay(mark: Mark) {
  const text = mark.activity;
  if (!text || text.length > 8192 || !["Stock", "ETF", "Mutual fund"].includes(mark.asset))
    return null;
  const lines = text.split(/\r?\n/);
  if (lines.length < 2 || lines.length > 101) return null;
  const header = lines.shift()!.split(",");
  if (header.length !== 5) return null;
  const [source, id, stamp, closing, price] = header as [string, string, string, string, string];
  const fund = mark.asset === "Mutual fund";
  if (
    !quantity.test(closing) ||
    !quantity.test(price) ||
    !isDate(stamp) ||
    stamp !== mark.asOf ||
    !mark.value ||
    !cash.test(mark.value)
  )
    return null;
  if (fund) {
    if (
      source !== "AMFI" ||
      id !== mark.schemeCode ||
      closing !== mark.fundUnits ||
      price !== mark.nav
    )
      return null;
  } else if (
    !["CDSL", "NSDL", "NOTE"].includes(source) ||
    !/^IN[A-Z0-9]{9}\d$/.test(id) ||
    closing.includes(".")
  )
    return null;
  const unit = 1000000n;
  const terminal = scaled(mark.value, 2);
  const target = scaled(closing, 6);
  if (
    target === 0n
      ? terminal !== 0n || price !== "0"
      : navValue(closing, price) !== display(terminal)
  )
    return null;
  const lots: { qty: bigint; cost: bigint }[] = [];
  const flows: Flow[] = [];
  const refs = new Set<string>();
  let units = 0n,
    realised = 0n,
    income = 0n,
    sipPaid = 0n,
    sipCount = 0,
    lastSip = "",
    settlements = 0,
    last = "",
    invested = 0n;
  for (const line of lines) {
    const parts = line.split(",");
    if (parts.length !== 6 && parts.length !== 8) return null;
    const [date, kind, qty, gross, charges, ref] = parts as [
      string,
      string,
      string,
      string,
      string,
      string,
    ];
    if (
      !isDate(date) ||
      date < "2000-01-01" ||
      date < last ||
      date > stamp ||
      !quantity.test(qty) ||
      !cash.test(gross) ||
      !cash.test(charges) ||
      !/^[A-Z][A-Z0-9-]{1,23}$/.test(ref) ||
      /OTP|PIN|CVV|PASS|TOKEN|SECRET|\d{6}/.test(ref) ||
      refs.has(ref)
    )
      return null;
    refs.add(ref);
    last = date;
    const q = scaled(qty, 6),
      amount = scaled(gross, 2),
      fee = scaled(charges, 2);
    if (!fund && q % unit !== 0n) return null;
    // Optional mapped execution fields are independent checks. Never infer
    // charges from the bank debit or round an aggregate of multiple fills.
    if (parts.length === 8) {
      const price = parts[6]!,
        net = parts[7]!;
      if (
        !["BUY", "SELL", "IPO", "SIP"].includes(kind) ||
        !quantity.test(price) ||
        !cash.test(net) ||
        navValue(qty, price) !== display(amount) ||
        scaled(net, 2) !== (kind === "SELL" ? amount - fee : amount + fee)
      )
        return null;
      settlements++;
    }
    if (["BUY", "IPO", "SIP"].includes(kind)) {
      if (!q || !amount || (kind === "IPO" && mark.asset !== "Stock") || (kind === "SIP" && !fund))
        return null;
      units += q;
      if (kind === "SIP") {
        sipCount++;
        sipPaid += amount + fee;
        lastSip = date;
      }
      invested += amount + fee;
      lots.push({ qty: q, cost: amount + fee });
      flows.push({ date, amount: -(amount + fee) });
    } else if (kind === "SELL") {
      if (!q || q > units || amount <= fee) return null;
      units -= q;
      realised += amount - fee;
      flows.push({ date, amount: amount - fee });
      let pending = q;
      while (pending > 0n) {
        const lot = lots[0]!;
        const used = pending < lot.qty ? pending : lot.qty;
        const removed = divRound(used * lot.cost, lot.qty);
        lot.qty -= used;
        lot.cost -= removed;
        pending -= used;
        realised -= removed;
        if (!lot.qty) lots.shift();
      }
    } else if (kind === "DIVIDEND" || kind === "FEE") {
      if (!invested || q || fee || !amount) return null;
      const net = kind === "FEE" ? -amount : amount;
      income += net;
      flows.push({ date, amount: net });
    } else if (kind === "SPLIT" || kind === "BONUS") {
      if (!units || !q || fee || amount || fund) return null;
      if (kind === "SPLIT") {
        if (q % unit || q < 2n * unit || q > 100n * unit) return null;
        for (const lot of lots) lot.qty *= q / unit;
        units *= q / unit;
      } else {
        lots.push({ qty: q, cost: 0n });
        units += q;
      }
    } else return null;
    if (units > 999999999n * unit) return null;
  }
  if (units !== target || !invested) return null;
  const cost = lots.reduce((s, l) => s + l.cost, 0n);
  const gain = terminal - cost + realised + income;
  return {
    source,
    id,
    closing,
    events: lines.length,
    settlements,
    sipCount,
    sipPaid,
    lastSip,
    invested: display(invested),
    basis: display(cost),
    realised: display(realised),
    unrealised: display(terminal - cost),
    netIncome: display(income),
    gain: display(gain),
    annual: () => percent(xirr([...flows, { date: stamp, amount: terminal }])),
  };
}
// File preview is independent of the register. The submitted mark must still
// reconcile with the owner's separately entered date, asset, price and value.
export function readActivityFile(bytes: ArrayBuffer) {
  if (!bytes.byteLength || bytes.byteLength > 8192) return null;
  let activity: string;
  try {
    activity = new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/\r?\n$/, "");
  } catch {
    return null;
  }
  const [source, schemeCode, asOf, closing, price] = activity.split(/\r?\n/, 1)[0]!.split(",");
  if (!asOf || !closing || !price || !quantity.test(closing) || !quantity.test(price)) return null;
  const fund = source === "AMFI";
  if (fund && (!schemeCode || !/^[1-9]\d{5}$/.test(schemeCode))) return null;
  const result = replay({
    activity,
    asset: fund ? "Mutual fund" : "Stock",
    asOf,
    value: closing === "0" ? "0" : navValue(closing, price),
    ...(fund ? { schemeCode, fundUnits: closing, nav: price } : {}),
  });
  return result ? activity : null;
}
export function activitySummary(mark: Mark, fresh: boolean) {
  const a = replay(mark);
  if (!a) return "";
  return (
    a.source +
    " mapped · " +
    a.events +
    " events" +
    (a.settlements
      ? " · " +
        a.settlements +
        (a.settlements === 1 ? " net amount checked" : " net amounts checked")
      : "") +
    " · " +
    a.closing +
    " units · FIFO cost ₹" +
    a.basis +
    " · realised ₹" +
    a.realised +
    " · unrealised ₹" +
    a.unrealised +
    " · dividends less fees ₹" +
    a.netIncome +
    " · total gain ₹" +
    a.gain +
    " · XIRR " +
    (fresh ? (a.annual() ?? "unavailable") : "withheld until price review")
  );
}
