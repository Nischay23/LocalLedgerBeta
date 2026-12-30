import { compareDemat } from "@/modules/connectors/demat";
import type { Registration } from "@/modules/finance/register";
import { z } from "zod";

// Deliberately no default transport, environment switch or HTTP route. The worker
// must supply a trusted, current, separately authorised grant before enabling use.
type Grant = {
  workspaceId: string;
  scope: "holdings:read" | "positions:read" | "fills:read";
  provider: "brokerCsv";
  expires: number;
  token: string;
  revision: number;
};
export async function reviewBrokerCSV(
  workspaceId: string,
  records: Registration[],
  grant: () => Grant | null,
  request: typeof fetch,
) {
  return readReport(workspaceId, "holdings:read", grant, request, async (get) =>
    compareDemat(await get("holdings/user"), records),
  );
}

async function readReport<T>(
  workspaceId: string,
  scope: Grant["scope"],
  grant: () => Grant | null,
  request: typeof fetch,
  read: (get: (path: string) => Promise<unknown>) => Promise<T>,
) {
  const current = grant();
  const initial = current ? { ...current } : null;
  const valid = () => {
    const g = grant();
    return (
      !!initial &&
      !!g &&
      g.workspaceId === workspaceId &&
      initial.workspaceId === workspaceId &&
      g.provider === "brokerCsv" &&
      initial.provider === "brokerCsv" &&
      g.scope === scope &&
      initial.scope === scope &&
      Number.isSafeInteger(g.revision) &&
      g.revision === initial.revision &&
      g.token === initial.token &&
      /^[a-zA-Z0-9._-]{16,4096}$/.test(g.token) &&
      Number.isSafeInteger(g.expires) &&
      g.expires > Date.now() &&
      g.expires === initial.expires
    );
  };
  if (!initial || !valid()) throw Error("Holdings access unavailable.");
  const cancel = new AbortController();
  const timer = setTimeout(() => cancel.abort(), 8000);
  try {
    let remaining = 24;
    const result = await read(async (path) => {
      if (!valid() || cancel.signal.aborted || remaining-- <= 0) throw Error();
      const res = await request("https://api.brokerCsv.in/v1/" + path, {
        method: "GET",
        redirect: "error",
        credentials: "omit",
        cache: "no-store",
        signal: cancel.signal,
        headers: {
          Accept: "application/json",
          "X-API-VERSION": "1.0",
          Authorization: "Bearer " + initial.token,
        },
      });
      if (
        res.status !== 200 ||
        res.redirected ||
        !res.body ||
        res.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json"
      )
        throw Error();
      const stream = res.body.getReader();
      let size = 0;
      const chunks = [];
      while (true) {
        const { done, value } = await stream.read();
        if (done) break;
        size += value.length;
        if (size > 262144 || !valid() || cancel.signal.aborted) throw Error();
        chunks.push(value);
      }
      if (!valid() || cancel.signal.aborted) throw Error();
      return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
    });
    if (!valid() || cancel.signal.aborted) throw Error();
    return result;
  } catch {
    throw Error("Holdings review unavailable.");
  } finally {
    clearTimeout(timer);
    cancel.abort();
  }
}

// Internal consent labels are separate from the provider's account entitlement.
// No positions or fills are market valuations or records of settled bank cash.
const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const isin = z.string().regex(/^IN[A-Z0-9]{9}\d$/);
const instrument = {
  trading_symbol: z.string().regex(/^[A-Z0-9&.-]{1,40}$/),
  exchange: z.enum(["NSE", "BSE"]),
  product: z.enum(["CNC", "MIS"]),
};
const position = z.object({
  ...instrument,
  segment: z.literal("CASH").optional(),
  symbol_isin: isin,
  quantity: z.int(),
});
const cash = {
  ...instrument,
  segment: z.literal("CASH"),
  brokerCsv_order_id: id,
  transaction_type: z.enum(["BUY", "SELL"]),
};
const order = z.object({
  ...cash,
  quantity: z.int().positive(),
  filled_quantity: z.int().nonnegative(),
});
const fill = z.object({
  ...cash,
  isin,
  brokerCsv_trade_id: id,
  quantity: z.int().positive(),
  price: z
    .number()
    .positive()
    .max(999999999)
    .refine((v) => /^\d+(\.\d{1,6})?$/.test(String(v))),
  trade_status: z.literal("COMPLETED"),
  trade_date_time: z.iso.datetime({ offset: true }),
});
function response<T extends z.ZodType>(schema: T, body: unknown): z.output<T> {
  const envelope = z.object({ status: z.literal("SUCCESS"), payload: z.unknown() }).parse(body);
  return schema.parse(envelope.payload);
}
export function reviewCashPositions(
  workspaceId: string,
  grant: () => Grant | null,
  request: typeof fetch,
) {
  return readReport(workspaceId, "positions:read", grant, request, async (get) => {
    const rows = response(
      z.object({ positions: z.array(position).max(500) }),
      await get("positions/user?segment=CASH"),
    ).positions;
    const keys = new Set(rows.map((r) => [r.symbol_isin, r.product, r.exchange].join("/")));
    if (keys.size !== rows.length) throw Error();
    return rows;
  });
}
// The documented list covers the trading day only. Stop on any disagreement or
// page-budget exhaustion rather than returning an incomplete set of executions.
export function reviewDayFills(
  workspaceId: string,
  grant: () => Grant | null,
  request: typeof fetch,
) {
  return readReport(workspaceId, "fills:read", grant, request, async (get) => {
    const seenOrders = new Set<string>(),
      seenTrades = new Set<string>();
    const executions: z.infer<typeof fill>[] = [];
    for (let page = 0; ; page++) {
      const rows = response(
        z.object({ order_list: z.array(order).max(100) }),
        await get("order/list?segment=CASH&page=" + page + "&page_size=100"),
      ).order_list;
      for (const o of rows) {
        if (seenOrders.has(o.brokerCsv_order_id) || o.filled_quantity > o.quantity) throw Error();
        seenOrders.add(o.brokerCsv_order_id);
        if (!o.filled_quantity) continue;
        let quantity = 0;
        for (let n = 0; ; n++) {
          const trades = response(
            z.object({ trade_list: z.array(fill).max(50) }),
            await get(
              "order/trades/" + o.brokerCsv_order_id + "?segment=CASH&page=" + n + "&page_size=50",
            ),
          ).trade_list;
          for (const f of trades) {
            if (
              seenTrades.has(f.brokerCsv_trade_id) ||
              f.brokerCsv_order_id !== o.brokerCsv_order_id ||
              f.exchange !== o.exchange ||
              f.product !== o.product ||
              f.trading_symbol !== o.trading_symbol ||
              f.transaction_type !== o.transaction_type
            )
              throw Error();
            quantity += f.quantity;
            if (quantity > o.filled_quantity) throw Error();
            seenTrades.add(f.brokerCsv_trade_id);
            executions.push(f);
          }
          if (trades.length < 50) break;
        }
        if (quantity !== o.filled_quantity) throw Error();
      }
      if (rows.length < 100) break;
    }
    return executions;
  });
}
