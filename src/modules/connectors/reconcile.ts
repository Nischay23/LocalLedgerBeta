import { bookSchema, today, type Book } from "@/modules/portfolio/book";
import type { ConnectorView } from "@/server/connectors";
import type { Command } from "./contracts";

// Explicit mappings for the synthetic catalogue. No inference from display names.
export function reconcile(book: Book, view: ConnectorView, command: Command): Book {
  const { action, provider: p } = command;
  if (
    (action.kind !== "map" && action.kind !== "unmap") ||
    action.target !== (p === "brokerCsv" ? "INEQ" : "a_fund")
  )
    throw Error();
  const next = { ...book };
  if (action.kind === "unmap") {
    if (!book[p] || (p === "brokerCsv" && book.events.some((e) => e.symbol === "INEQ")))
      throw Error();
    delete next[p];
    return next;
  }
  const state = view.items.find((i) => i.provider === p)?.state;
  if (!state?.scheduled || state.error || !state.snapshot || !state.checked) throw Error();
  const { asOf, rows } = state.snapshot;
  const row = rows[0];
  if (!row || rows.length !== 1 || asOf !== today || book[p]) throw Error();
  if (p === "brokerCsv") {
    if (row.id !== "INEDEMO00001" || !row.units || book.events.some((e) => e.symbol === "INEQ"))
      throw Error();
    next.brokerCsv = {
      id: row.id,
      account: "DEMO-D",
      asOf,
      checked: state.checked,
      units: row.units,
      average: row.rupees,
    };
  } else {
    if (
      row.id !== "990001" ||
      row.units !== null ||
      book.events.some((e) => e.symbol === "a_fund" && e.kind === "price" && e.date >= asOf)
    )
      throw Error();
    next.amfi = { id: row.id, asOf, checked: state.checked, price: row.rupees };
  }
  return bookSchema.parse(next);
}
