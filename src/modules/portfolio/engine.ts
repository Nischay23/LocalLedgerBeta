import { Money, divRound, formatMoney, allocateLargestRemainder } from "@/lib/money";
import { latestSnapshot } from "@/modules/finance/context";
import { evaluateFreshness } from "@/modules/finance/freshness";
import type { Dataset } from "@/modules/finance/schema";
import { DEMO_FRESHNESS_POLICY, DEMO_NOW } from "@/lib/demo/config";
import {
  instruments,
  minor,
  symbols,
  today,
  eventSchema,
  type Book,
  type Entry,
  type SymbolId,
} from "./book";
import { xirr, percent, type Flow } from "./returns";

const scale = 1000000n;
const money = (n: bigint) => formatMoney(Money.fromMinor(n));
const instant = (d: string) => d + "T09:00:00+05:30";
const sum = (items: bigint[]) => items.reduce((a, b) => a + b, 0n);
type Quote = Extract<Entry, { kind: "price" }>;
function mark(units: bigint, quote: Quote) {
  return divRound(
    units * minor(quote.amount, 6) * (quote.fx ? minor(quote.fx, 6) : scale) * 100n,
    scale ** 3n,
  );
}

export function replay(entries: Entry[], openingLot?: Book["brokerCsv"]) {
  const lots: { units: bigint; cost: bigint }[] = [];
  const flows: Flow[] = [];
  let units = 0n,
    realised = 0n,
    fees = 0n,
    dividends = 0n,
    charges = 0n,
    contributions = 0n;
  if (openingLot) {
    units = BigInt(openingLot.units) * scale;
    contributions = divRound(units * minor(openingLot.average, 6) * 100n, scale ** 2n);
    if (!contributions) throw Error();
    lots.push({ units, cost: contributions });
  }
  let quote: Quote | undefined;
  const history: { date: string; price: string; value: string; minor: string }[] = [];
  for (const e of [...entries].sort((a, b) => a.date.localeCompare(b.date))) {
    const date = e.date;
    if (e.kind === "price") {
      quote = e;
      const value = mark(units, e);
      history.push({
        date,
        price: e.fx ? "$" + e.amount + " × ₹" + e.fx + "/USD" : "₹" + e.amount,
        value: money(value),
        minor: String(value),
      });
    } else if ("multiple" in e) {
      if (!units) throw Error();
      for (const l of lots) l.units *= BigInt(e.multiple);
      units *= BigInt(e.multiple);
      quote = undefined;
    } else if ("units" in e) {
      const count = minor(e.units, 6),
        fee = minor(e.fee),
        amount = minor(e.amount);
      fees += fee;
      if (e.kind === "sell") {
        if (count > units) throw Error();
        let rest = count,
          basis = 0n;
        while (rest > 0n) {
          const lot = lots[0]!;
          const take = lot.units < rest ? lot.units : rest;
          const cost = divRound(lot.cost * take, lot.units);
          basis += cost;
          lot.cost -= cost;
          lot.units -= take;
          rest -= take;
          if (!lot.units) lots.shift();
        }
        units -= count;
        realised += amount - fee - basis;
        flows.push({ date, amount: amount - fee });
      } else {
        if (!units && quote && quote.date < date) quote = undefined;
        lots.push({ units: count, cost: amount + fee });
        units += count;
        contributions += amount + fee;
        flows.push({ date, amount: -amount - fee });
      }
    } else {
      if (!units) throw Error();
      const amount = minor(e.amount);
      if (e.kind === "dividend") dividends += amount;
      else {
        charges += amount;
        fees += amount;
      }
      flows.push({ date, amount: e.kind === "dividend" ? amount : -amount });
    }
    if (units > 1000000000000n) throw Error();
  }
  const value = !units ? 0n : quote ? mark(units, quote) : null;
  const cost = sum(lots.map((l) => l.cost));
  const unrealised = value === null ? null : value - cost;
  const gain = unrealised === null ? null : unrealised + realised + dividends - charges;
  if (value !== null) flows.push({ date: today, amount: value });
  return {
    units,
    value,
    cost,
    realised,
    fees,
    dividends,
    charges,
    unrealised,
    gain,
    contributions,
    flows,
    history,
    quote,
  };
}

// Synthetic opening lots reconcile to the existing account snapshots exactly.
// Only use this history for the recognised fixture accounts.
function opening(d: Dataset): Entry[] {
  const events: Entry[] = [];
  if (latestSnapshot(d, "a_fund")?.id === "sn_fund_2")
    events.push(
      {
        symbol: "a_fund",
        kind: "buy",
        date: "2025-12-02",
        units: "400",
        amount: "31000",
        fee: "10",
      },
      { symbol: "a_fund", kind: "sip", date: "2026-06-02", units: "50", amount: "4100", fee: "0" },
      { symbol: "a_fund", kind: "sip", date: "2026-11-07", units: "50", amount: "5000", fee: "0" },
      { symbol: "a_fund", kind: "price", date: "2026-11-15", amount: "92" },
      { symbol: "a_fund", kind: "price", date: "2026-11-30", amount: "96.50" },
    );
  if (latestSnapshot(d, "a_fd")?.id === "sn_fd_1")
    events.push(
      { symbol: "a_fd", kind: "buy", date: "2025-12-02", units: "1", amount: "145000", fee: "0" },
      { symbol: "a_fd", kind: "price", date: "2026-11-20", amount: "150000" },
    );
  const staff_shares = latestSnapshot(d, "a_staff_shares");
  if (staff_shares?.id === "sn_staff_shares_1" || staff_shares?.id === "sn_staff_shares_2") {
    events.push({
      symbol: "a_staff_shares",
      kind: "buy",
      date: "2026-03-01",
      units: "10",
      amount: "25000",
      fee: "0",
    });
    if (staff_shares.value)
      events.push({
        symbol: "a_staff_shares",
        kind: "price",
        date: "2026-12-01",
        amount: "37.50",
        fx: "80",
      });
  }
  return events;
}

export function portfolio(dataset: Dataset, book: Book = { events: [], watch: [] }, revision = 0) {
  const seed = opening(dataset).map((e) => eventSchema.parse(e));
  const openingKeys = new Set(seed.map((e) => JSON.stringify(e)));
  if (
    book.events.some(
      (e) => e.kind !== "price" && openingKeys.has(JSON.stringify(eventSchema.parse(e))),
    )
  )
    throw Error("Duplicate opening record");
  const nav: Entry | undefined = book.amfi
    ? { symbol: "a_fund", kind: "price", date: book.amfi.asOf, amount: book.amfi.price }
    : undefined;
  if (
    book.brokerCsv &&
    book.events.some(
      (e) => e.symbol === "INEQ" && (e.kind !== "price" || e.date < book.brokerCsv!.asOf),
    )
  )
    throw Error("Resolve overlapping holdings first");
  const all = [...seed, ...(nav ? [nav] : []), ...book.events];
  const projected = {
    ...dataset,
    accounts: [...dataset.accounts],
    snapshots: [...dataset.snapshots],
  };
  const positions: (ReturnType<typeof replay> & {
    symbol: SymbolId;
    name: string;
    category: string;
    status: string;
    source: string;
    observedAt: string | null;
  })[] = [];
  for (const symbol of symbols) {
    const events = all.filter((e) => e.symbol === symbol);
    const openingLot = symbol === "INEQ" ? book.brokerCsv : undefined;
    if (!events.length && !openingLot) continue;
    const [name, category] = instruments[symbol];
    const result = replay(events, openingLot);
    const { quote, value, units } = result;
    if (!result.contributions) throw Error();
    const manual = quote && book.events.includes(quote);
    const existing = latestSnapshot(dataset, symbol);
    if (existing && !seed.some((e) => e.symbol === symbol)) throw Error();
    const source =
      nav && quote === nav
        ? "AMFI · 990001"
        : openingLot
          ? "BrokerCSV · DEMO-D · INEDEMO00001" + (manual ? " · manual quote" : "")
          : manual
            ? "Manual synthetic quote"
            : (existing?.source.label ?? "Synthetic register");
    const observedAt = quote ? instant(quote.date) : null;
    const kind =
      manual || (quote && quote === nav)
        ? "market_price"
        : (existing?.freshnessKind ?? "market_price");
    const status = units
      ? evaluateFreshness(observedAt, kind, DEMO_FRESHNESS_POLICY, DEMO_NOW).status
      : "closed";
    if (
      openingLot ||
      (nav && symbol === "a_fund") ||
      book.events.some((e) => e.symbol === symbol)
    ) {
      if (!existing)
        projected.accounts.push({
          id: symbol,
          name,
          kind: "broker_holdings",
          sourceId: "s_manual",
          institutionName: openingLot ? "BrokerCSV" : "Synthetic register",
          maskedRef: openingLot?.account ?? "DEMO",
        });
      projected.snapshots = projected.snapshots.filter((s) => s.accountId !== symbol);
      projected.snapshots.push({
        id: "register/" + symbol,
        accountId: symbol,
        kind: "valuation",
        observedAt: units && observedAt ? observedAt : DEMO_NOW,
        source: { sourceType: "calculated", label: units ? source : "Closed position" },
        freshnessKind: kind,
        value: value === null ? null : Money.fromMinor(value),
        ...(value === null
          ? { missingInputs: [symbol === "a_staff_shares" ? "dated price and FX" : "dated price"] }
          : {}),
      });
    }
    positions.push({ symbol, name, category, status, source, observedAt, ...result });
  }
  const omitted = dataset.accounts
    .filter(
      (a) =>
        ["broker_holdings", "mutual_fund", "deposit", "staff_equity"].includes(a.kind) &&
        !positions.some((p) => p.symbol === a.id),
    )
    .map((a) => a.name);
  const total = sum(positions.map((p) => p.value ?? 0n));
  const cost = sum(positions.map((p) => p.cost));
  const basis = sum(positions.map((p) => p.contributions));
  const complete =
    positions.length > 0 && !omitted.length && positions.every((p) => p.value !== null);
  const gains = sum(positions.map((p) => p.gain ?? 0n));
  const current = complete && positions.every((p) => p.status === "fresh" || p.status === "closed");
  const priced = positions.filter((p) => p.value !== null && p.value > 0n);
  const parts = priced.length
    ? allocateLargestRemainder(
        10000n,
        priced.map((p) => p.value!),
      )
    : [];
  const holdings = positions
    .map((p) => ({
      symbol: p.symbol,
      name: p.name,
      category: p.category,
      source: p.source,
      observedAt: p.observedAt,
      status: p.status,
      units:
        (p.units / scale).toString() +
        (p.units % scale
          ? "." +
            String(p.units % scale)
              .padStart(6, "0")
              .replace(/0+$/, "")
          : ""),
      cost: money(p.cost),
      realised: money(p.realised),
      unrealised: p.unrealised === null ? null : money(p.unrealised),
      value: p.value === null ? null : money(p.value),
      history: p.history,
      share: p.value !== null && total ? Number(parts[priced.indexOf(p)] ?? 0n) : null,
      annual:
        !(book.brokerCsv && p.symbol === "INEQ") &&
        p.value !== null &&
        (p.status === "fresh" || p.status === "closed")
          ? percent(xirr(p.flows))
          : null,
    }))
    .sort((a, b) => (b.share ?? -1) - (a.share ?? -1));
  const report = {
    revision,
    planned: dataset.plannedContributions
      .filter((c) => c.kind === "sip" && c.status === "unpaid")
      .map((c) => ({ name: c.name, date: c.dueDate, amount: formatMoney(c.amount) })),
    invested: money(basis),
    watch: book.watch,
    mappings: { brokerCsv: book.brokerCsv ?? null, amfi: book.amfi ?? null },
    events: all,
    custom: book.events.length,
    holdings,
    omitted,
    complete,
    current,
    cost: money(cost),
    value: money(total),
    realised: money(sum(positions.map((p) => p.realised))),
    unrealised: complete ? money(sum(positions.map((p) => p.unrealised!))) : null,
    fees: money(sum(positions.map((p) => p.fees))),
    dividends: money(sum(positions.map((p) => p.dividends))),
    gain: complete ? money(gains) : null,
    absolute: complete && basis ? percent(divRound(gains * 10000n, basis)) : null,
    annual: current && !book.brokerCsv ? percent(xirr(positions.flatMap((p) => p.flows))) : null,
    downside: money(divRound(total * 90n, 100n)),
    upside: money(divRound(total * 110n, 100n)),
  };
  return { ...projected, portfolio: report };
}
export type Portfolio = ReturnType<typeof portfolio>["portfolio"];
