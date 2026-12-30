import { connectorKey } from "./crypto";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { fixtures, snapshotSchema, type Reader } from "@/modules/connectors/adapters";
import {
  legacyTerms,
  interval,
  provider,
  providers,
  registry,
  terms,
  type Command,
  type Provider,
} from "@/modules/connectors/contracts";
import type { Transaction } from "./db";
import { seal, open } from "./crypto";

const day = 86400000;
const grant = z.strictObject({
  terms: z.enum([legacyTerms, terms]),
  scope: z.enum(["holdings:read", "nav:read"]),
  hours: interval.optional(),
  tokenUntil: z.int().optional(),
  granted: z.int(),
  expires: z.int(),
  credential: z
    .string()
    .regex(/^sandbox_[a-f0-9]{64}$/)
    .nullable(),
  due: z.int().nullable(),
  attempted: z.int().nullable(),
  checked: z.int().nullable(),
  failures: z.int().min(0).max(3),
  error: z.enum(["temporary", "invalid response"]).nullable(),
  snapshot: snapshotSchema.nullable(),
});
const event = z.strictObject({
  provider,
  at: z.int(),
  kind: z.enum([
    "granted",
    "renewed",
    "token rotated",
    "mapped",
    "unmapped",
    "revoked",
    "expired",
    "updated",
    "unchanged",
    "retry",
    "paused",
    "restore reset",
  ]),
  terms: z.enum([legacyTerms, terms]),
  scope: z.enum(["holdings:read", "nav:read"]),
});
export const connectorSchema = z.strictObject({
  links: z.partialRecord(provider, grant),
  audit: z.array(event).max(80),
});
export type Book = z.output<typeof connectorSchema>;
function log(book: Book, p: Provider, at: number, kind: z.output<typeof event>["kind"]) {
  book.audit.unshift({
    provider: p,
    at,
    kind,
    terms: book.links[p]?.terms ?? terms,
    scope: registry[p].scope,
  });
  book.audit.length = Math.min(80, book.audit.length);
}
export function archiveOnly(book: Book, now: number) {
  for (const p of providers) if (book.links[p]) log(book, p, now, "restore reset");
  book.links = {};
}
export class TemporaryFailure extends Error {}
// Synchronous fixture readers only. Live I/O must run outside database transactions.
export function advance(
  book: Book,
  now: number,
  command?: Command,
  readers: Readonly<Record<Provider, Reader>> = fixtures,
  unattended = false,
) {
  let changed = false;
  for (const p of providers) {
    const link = book.links[p];
    if (unattended && link?.terms !== terms) continue;
    if (link && now >= link.expires) {
      log(book, p, now, "expired");
      delete book.links[p];
      changed = true;
    }
  }
  if (command) {
    const { provider: p, action } = command;
    const link = book.links[p];
    if (action.kind === "grant" || action.kind === "renew") {
      if (
        (action.kind === "grant" ? !!link : !link) ||
        action.scope !== registry[p].scope ||
        action.terms !== terms ||
        !action.consent
      )
        return null;
      book.links[p] = {
        hours: action.hours ?? 24,
        tokenUntil: p === "brokerCsv" ? now + day / 2 : undefined,
        granted: now,
        expires: now + 7 * day,
        scope: action.scope,
        terms,
        credential: p === "brokerCsv" ? "sandbox_" + randomBytes(32).toString("hex") : null,
        due: now,
        attempted: null,
        checked: link?.terms === terms ? link.checked : null,
        failures: 0,
        error: null,
        snapshot: link?.terms === terms ? link.snapshot : null,
      };
      log(book, p, now, link ? "renewed" : "granted");
    } else if (action.kind === "unmap") {
      log(book, p, now, "unmapped");
      return true;
    } else if (!link) return null;
    else if (action.kind === "revoke") {
      log(book, p, now, "revoked");
      delete book.links[p];
      return true;
    } else if (action.kind === "map") {
      if (!link.snapshot || link.error || link.terms !== terms) return null;
      log(book, p, now, "mapped");
      return true;
    } else if (link.failures) {
      if (link.due !== null) return null;
      link.failures = 0;
      link.due = now;
    }
  }
  for (const p of providers) {
    const link = book.links[p];
    if (unattended && link?.terms !== terms) continue;
    if (!link || link.due === null || (command ? command.provider !== p : link.due > now)) continue;
    changed = true;
    link.attempted = now;
    try {
      if (link.scope !== registry[p].scope || link.granted > now) throw Error();
      if (p === "brokerCsv" && now >= (link.tokenUntil ?? link.granted + day / 2)) {
        link.credential = "sandbox_" + randomBytes(32).toString("hex");
        link.tokenUntil = Math.min(now + day / 2, link.expires);
        log(book, p, now, "token rotated");
      }
      const next = snapshotSchema.parse(readers[p](link.credential));
      if (
        next.rows.length !== 1 ||
        next.asOf > new Date(now).toISOString().slice(0, 10) ||
        (link.snapshot && next.asOf < link.snapshot.asOf) ||
        next.rows.some((r) =>
          p === "brokerCsv"
            ? r.units === null || r.id !== "INEDEMO00001"
            : r.units !== null || r.id === "INEDEMO00001",
        )
      )
        throw Error();
      const same = JSON.stringify(next) === JSON.stringify(link.snapshot);
      if (!same) link.snapshot = next;
      log(book, p, now, same ? "unchanged" : "updated");
      link.checked = now;
      link.due = now + (link.hours ?? 24) * 3600000;
      link.failures = 0;
      link.error = null;
    } catch (e) {
      link.failures++;
      link.error = e instanceof TemporaryFailure ? "temporary" : "invalid response";
      link.due =
        link.error === "temporary" && link.failures < 3
          ? now + 60000 * 2 ** (link.failures - 1)
          : null;
      log(book, p, now, link.due === null ? "paused" : "retry");
    }
  }
  return changed;
}
export function project(book: Book, revision: number, now: number) {
  return {
    revision,
    audit: book.audit,
    items: providers.map((provider) => {
      const link = book.links[provider];
      return {
        provider,
        state:
          link && link.expires > now
            ? {
                expiring: link.expires - now < day,
                scheduled: link.terms === terms,
                hours: link.hours ?? 24,
                tokenUntil: link.tokenUntil ?? null,
                granted: link.granted,
                expires: link.expires,
                checked: link.checked,
                attempted: link.attempted,
                error: link.error,
                due: link.due !== null && link.due < link.expires ? link.due : null,
                snapshot: link.snapshot,
                stale: !link.snapshot || now - Date.parse(link.snapshot.asOf) >= 2 * day,
              }
            : null,
      };
    }),
  };
}
export type ConnectorView = ReturnType<typeof project>;
export async function connections(tx: Transaction, workspaceId: string, command?: Command) {
  const where = { workspaceId };
  const row = await tx.connectorBook.findUnique({ where });
  let revision = row?.revision ?? 0;
  if (command && revision !== command.revision) return null;
  const book: Book = row
    ? connectorSchema.parse(
        open(row.payload, [workspaceId, "connectors", String(revision)], connectorKey()),
      )
    : { links: {}, audit: [] };
  const now = Date.now();
  const changed = advance(book, now, command);
  if (changed === null) return null;
  if (changed) {
    const data = {
      wakeAt: wakeAt(book),
      revision: revision + 1,
      payload: seal(book, [workspaceId, "connectors", String(revision + 1)], connectorKey()),
    };
    const result = row
      ? await tx.connectorBook.updateMany({ where: { workspaceId, revision }, data })
      : await tx.connectorBook.createMany({
          data: [{ workspaceId, ...data }],
          skipDuplicates: true,
        });
    if (!result.count) return null;
    revision++;
  }
  return project(book, revision, now);
}
export function wakeAt(book: Book) {
  const due = providers.flatMap((p) => {
    const link = book.links[p];
    return link?.terms === terms ? [Math.min(link.due ?? link.expires, link.expires)] : [];
  });
  return due.length ? new Date(Math.min(...due)) : null;
}
