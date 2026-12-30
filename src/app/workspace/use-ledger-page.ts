import { useEffect, useMemo, useState } from "react";
import { pageRows, type LedgerFilters, type LedgerPage } from "@/modules/finance/ledger-page";
import type { FinanceView } from "./finance-panel";
import { useSearchTerm } from "@/components/use-search";

export function useLedgerPage(
  view: FinanceView,
  search: string,
  kind: string,
  limit: 10 | 20,
  { from, to, category }: LedgerFilters = {},
) {
  const query = useSearchTerm(search);
  const filters = JSON.stringify({ from, to, category });
  const [cursor, setCursor] = useState({ filters, query, kind, offset: 0, source: view.ledger });
  const offset =
    cursor.filters === filters &&
    cursor.query === query &&
    cursor.kind === kind &&
    cursor.source === view.ledger
      ? cursor.offset
      : 0;
  const setOffset = (offset: number) =>
    setCursor({ filters, query, kind, offset, source: view.ledger });
  const window = view.ledgerWindow;
  const remote =
    !!window &&
    (!!from ||
      !!to ||
      !!category ||
      !!query.trim() ||
      !!kind ||
      offset + limit > view.ledger.length);
  const key = remote
    ? JSON.stringify({
        op: "ledgerPage",
        from: from || undefined,
        to: to || undefined,
        category: category || undefined,
        query,
        kind,
        offset,
        limit,
        version: window.version,
      })
    : "";
  const [response, setResponse] = useState<{ key: string; page?: LedgerPage }>();
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const { signal } = controller;
    void fetch("/api/private", {
      method: "POST",
      cache: "no-store",
      signal,
      headers: { "content-type": "application/json" },
      body: key,
    })
      .then(async (res) => {
        if (res.status === 401 && !signal.aborted) location.reload();
        if (!res.ok) throw Error();
        const page: LedgerPage = await res.json();
        if (!signal.aborted) setResponse({ key, page });
      })
      .catch(() => {
        if (!signal.aborted) setResponse({ key });
      });
    return () => controller.abort();
  }, [key]);
  const local = useMemo(
    () => pageRows(view.ledger, query, kind, offset, limit, { from, to, category }),
    [view.ledger, query, kind, offset, limit, from, to, category],
  );
  const page = remote
    ? response?.key === key
      ? response.page
      : undefined
    : window
      ? { ...local, months: window.months ?? local.months, count: window.count, net: window.net }
      : local;
  return {
    offset,
    setOffset,
    months: page?.months ?? [],
    rows: page?.rows ?? [],
    count: page?.count ?? 0,
    net: page?.net,
    pending: !page && response?.key !== key,
    failed: !page && response?.key === key,
  };
}
