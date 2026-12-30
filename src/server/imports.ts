import { conflict, mapping } from "@/modules/imports/unify";
import { matchJournal } from "@/modules/imports/journal-matches";
import { readPlan, writePlan } from "./planning";
import { randomUUID, createHmac, timingSafeEqual, hkdfSync } from "node:crypto";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { formats, limit, encodedLimit } from "@/modules/imports/templates";
import { extractNative, nativeReview } from "@/modules/imports/native";
import {
  parseStatement,
  reviewedStatement,
  hash,
  reconcile,
  InvalidStatement,
  type Batch,
} from "@/modules/imports/statement";
import { key, open, seal } from "./crypto";
import { allow, withinWorkspace, lockAccount } from "./auth";
import type { Transaction } from "./db";

const upload = {
  native: nativeReview.optional(),
  journalChoices: z
    .record(z.string().regex(/^[1-9][0-9]{0,2}$/), z.union([z.literal("distinct"), z.uuid()]))
    .optional(),
  labels: z
    .record(
      z.string().regex(/^[1-9][0-9]{0,2}$/),
      z
        .string()
        .trim()
        .regex(/^[a-zA-Z][a-zA-Z .&'-]{0,39}$/),
    )
    .optional(),
  source: z.enum(["BANKA", "BANKB", "CARD", "BROKERCSV"]),
  format: z.enum(formats),
  content: z.string().min(1).max(encodedLimit),
  choices: z.record(
    z.string().regex(/^[1-9][0-9]{0,2}$/),
    z.string().regex(/^(distinct|[a-f0-9]{64}-[0-9]{1,3})$/),
  ),
};
export const importCommand = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("preview"), ...upload }),
  z.strictObject({
    op: z.literal("confirm"),
    ...upload,
    until: z.number().int(),
    proof: z.string().regex(/^[0-9a-f]{64}$/),
  }),
  z.strictObject({ op: z.literal("forgetOriginal"), id: z.uuid() }),
  z.strictObject({
    op: z.literal("statementStatus"),
    id: z.uuid(),
    action: z.enum(["void", "undo"]),
    approval: z
      .strictObject({ until: z.int().positive(), proof: z.string().regex(/^[a-f0-9]{64}$/) })
      .optional(),
  }),
]);
export async function batches(
  tx: Transaction,
  workspaceId: string,
  plan?: Awaited<ReturnType<typeof readPlan>>,
) {
  // Never copy encrypted statement files out of PostgreSQL just to draw a retention badge.
  // This runs in the same authenticated, RLS-scoped transaction as the statement reader.
  const records = await tx.$queryRaw<
    {
      id: string;
      workspaceId: string;
      fingerprint: string;
      attempts: number;
      createdAt: Date;
      retained: boolean;
      payload: unknown;
    }[]
  >`
    SELECT "id","workspaceId","fingerprint","attempts","createdAt","payload",
      "original" IS NOT NULL AS "retained" FROM "ImportBatch"
    WHERE "workspaceId" = ${workspaceId}::uuid ORDER BY "createdAt" DESC, "id" ASC`;
  const { book, revision } = plan ?? (await readPlan(tx, workspaceId));
  const imports = hash(JSON.stringify(records.map((r) => r.id)));
  return records.map(({ payload, ...record }) => {
    const events = book.statementEvents?.filter((e) => e.id === record.id) ?? [];
    const last = events.at(-1);
    return {
      ...record,
      events,
      voidedAt: last?.action === "void" ? last.at : null,
      canUndo:
        book.voidUndo?.id === record.id &&
        book.voidUndo.revision === revision &&
        book.voidUndo.imports === imports,
      batch: open<Batch>(payload, [workspaceId, "import", record.id]),
    };
  });
}
export function importHistory(records: Awaited<ReturnType<typeof batches>>) {
  return records.map(({ id, attempts, createdAt, retained, batch, events, voidedAt, canUndo }) => {
    const accepted = batch.entries.filter((r) => !r.duplicateOf);
    return {
      id,
      events,
      voidedAt,
      canUndo,
      attempts,
      createdAt: createdAt.toISOString(),
      retained,
      source: batch.source,
      format: batch.format,
      account: batch.account,
      start: batch.start,
      end: batch.end,
      closing: batch.closing,
      parsed: batch.entries.length,
      accepted: accepted.length,
      reviewed: batch.entries.filter((r) => r.reviewed).length,
      net: accepted.reduce((sum, r) => sum + BigInt(r.minor), 0n).toString(),
      rows: batch.entries.map(
        ({
          origin,
          position,
          date,
          label,
          displayLabel,
          kind,
          minor,
          balanceMinor,
          units,
          duplicateOf,
          journalDecision,
          related,
          ref,
        }) => ({
          ...(origin ? { origin } : {}),
          position,
          date,
          label,
          ...(displayLabel ? { displayLabel } : {}),
          kind,
          minor,
          ...(balanceMinor !== undefined ? { balanceMinor } : {}),
          units,
          duplicateOf,
          ...(journalDecision ? { journalDecision } : {}),
          related,
          ref,
        }),
      ),
    };
  });
}
export type ImportHistory = Awaited<ReturnType<typeof importHistory>>;
type Request = z.output<typeof importCommand>;
type StatusRequest = Extract<Request, { op: "statementStatus" }>;
export type StatusReview = {
  id: string;
  action: StatusRequest["action"];
  rows: number;
  linked: number;
  net: string;
  closingBefore: string | null;
  closingAfter: string | null;
  approval: { proof: string; until: number };
};
async function changeStatus(
  tx: Transaction,
  workspaceId: string,
  token: string | undefined,
  request: StatusRequest,
) {
  await lockAccount(tx, "journal:" + workspaceId);
  const plan = await readPlan(tx, workspaceId);
  const { book, revision } = plan;
  const records = await batches(tx, workspaceId, plan);
  const selected = records.find((r) => r.id === request.id);
  const undo = request.action === "undo";
  if (!selected || !!selected.voidedAt !== undo || (undo && !selected.canUndo))
    return { error: "Statement unavailable or changed. Refresh before reviewing." };
  if ((book.statementEvents?.length ?? 0) >= (undo ? 256 : 255))
    return { error: "Statement review log full. Preserve your archive." };
  const active = records.filter((r) => !r.voidedAt);
  const { batch, id } = selected;
  const rows = batch.entries.filter((r) => !r.duplicateOf);
  const keys = new Set(rows.map((r) => r.key));
  if (
    !undo &&
    active.some(
      (r) =>
        r.id !== id &&
        r.batch.entries.some(
          (row) =>
            (row.duplicateOf && keys.has(row.duplicateOf)) ||
            (row.adjusts && keys.has(row.adjusts)),
        ),
    )
  )
    return {
      error:
        "Another statement relies on these rows. Review its duplicate, refund or reversal first.",
    };
  const account = mapping(batch).id;
  const journalIds = new Set(rows.map((r) => account + "/" + r.key));
  const links: [string, string][] = undo
    ? book.voidUndo!.links
    : (book.journal ?? []).flatMap((row) =>
        row.supersededBy && journalIds.has(row.supersededBy)
          ? [[row.id, row.supersededBy] as [string, string]]
          : [],
      );
  const closing = (items: typeof records) =>
    items
      .filter((r) => mapping(r.batch).id === account)
      .sort(
        (a, b) =>
          b.batch.end.localeCompare(a.batch.end) ||
          b.batch.fileHash.localeCompare(a.batch.fileHash),
      )[0]?.batch.calculated ?? null;
  const imports = hash(JSON.stringify(records.map((r) => r.id)));
  const summary = {
    id,
    action: request.action,
    rows: rows.length,
    linked: links.length,
    net: rows.reduce((sum, row) => sum + BigInt(row.minor), 0n).toString(),
    closingBefore: closing(active),
    closingAfter: closing(undo ? [...active, selected] : active.filter((r) => r.id !== id)),
  };
  const until = request.approval?.until ?? Date.now() + 120000;
  const proof = createHmac(
    "sha256",
    Buffer.from(hkdfSync("sha256", key(), workspaceId, "statement-status-v1", 32)),
  )
    .update(
      JSON.stringify([token, workspaceId, revision, imports, selected.fingerprint, summary, until]),
    )
    .digest("hex");
  if (!request.approval)
    return { statusReview: { ...summary, approval: { until, proof } } satisfies StatusReview };
  if (
    until <= Date.now() ||
    !timingSafeEqual(Buffer.from(request.approval.proof), Buffer.from(proof))
  )
    return { error: "Review expired or records changed. Review again." };
  for (const [journalId, reference] of links) {
    const row = book.journal?.find((r) => r.id === journalId);
    if (!row || (undo ? row.supersededBy !== undefined : row.supersededBy !== reference))
      throw Error("Stale journal");
    if (undo) row.supersededBy = reference;
    else delete row.supersededBy;
  }
  if (undo) delete book.voidUndo;
  else book.voidUndo = { id, revision: revision + 1, imports, links };
  (book.statementEvents ??= []).push({ id, action: request.action, at: new Date().toISOString() });
  delete book.cash;
  if (!(await writePlan(tx, workspaceId, revision, book)))
    return { error: "Records changed. Refresh before reviewing." };
  return { statusSaved: request.action };
}
export function ingestion(token: string | undefined, request: Request) {
  return withinWorkspace(token, async (tx, workspaceId) => {
    // The limiter upsert takes a transaction-scoped row lock, serializing imports
    // even for different sessions belonging to the same workspace.
    await allow("imports:" + workspaceId, 150, tx);
    if (request.op === "statementStatus") return changeStatus(tx, workspaceId, token, request);
    if (request.op === "forgetOriginal") {
      const result = await tx.importBatch.updateMany({
        where: { workspaceId, id: request.id },
        data: { original: Prisma.DbNull },
      });
      return result.count ? { removed: true } : { error: "Statement unavailable." };
    }
    try {
      const bytes = Buffer.from(request.content, "base64");
      if (!bytes.length || bytes.length > limit || bytes.toString("base64") !== request.content)
        throw new InvalidStatement("Invalid file or size.");
      const native = request.native;
      const draft = native
        ? await extractNative(request.source, request.format, bytes, native)
        : undefined;
      if (native && draft && !native.verified && request.op === "preview")
        return { draft, issue: "" };
      let statement;
      try {
        statement =
          native && draft
            ? reviewedStatement(draft, native, request.format, bytes)
            : await parseStatement(request.source, request.format, request.content);
      } catch (e) {
        if (draft && request.op === "preview" && e instanceof InvalidStatement)
          return { draft, issue: e.message };
        throw e;
      }
      if (request.op === "confirm") await lockAccount(tx, "journal:" + workspaceId);
      const plan = await readPlan(tx, workspaceId);
      const all = await batches(tx, workspaceId, plan);
      const prior = all.filter((r) => !r.voidedAt);
      const fingerprint = hash(workspaceId + statement.fileHash);
      if (all.some((r) => r.fingerprint === fingerprint && r.voidedAt))
        return {
          error: "This original is voided. Review its history or select a corrected statement.",
        };
      const repeat = prior.find((b) => b.fingerprint === fingerprint);
      if (
        repeat &&
        (repeat.batch.account !== statement.account ||
          repeat.batch.source !== statement.source ||
          repeat.batch.parser !== statement.parser)
      )
        return { error: "This original was already confirmed with another mapping." };
      if (!repeat && all.length >= 20)
        return { error: "This workspace holds up to 20 statements." };
      const result = repeat
        ? { batch: repeat.batch, problems: [], reviews: [], net: "0" }
        : reconcile(
            statement,
            prior.map((b) => b.batch),
            request.choices,
          );
      if (!repeat && !result.reviews.length) {
        const problem = conflict(
          result.batch,
          prior.map((b) => b.batch),
        );
        if (problem) result.problems.push(problem);
      }
      // A display correction never changes the original row, duplicate key or amount.
      const labels = Object.entries(request.labels ?? {});
      for (const [position, label] of labels) {
        const row = result.batch.entries.find((r) => r.position === Number(position));
        if (repeat || !row || row.duplicateOf)
          return { error: "Only new statement rows can be relabelled." };
        row.displayLabel = label;
      }
      const { book, revision } = plan;
      if (book.ownerSince && statement.parser === 1)
        return {
          error:
            "Test statements are disabled here. Use a mapped bank or card CSV or review a redacted issuer layout.",
        };
      const matches =
        !repeat && !result.reviews.length && !result.problems.length
          ? matchJournal(result.batch, book.journal ?? [], request.journalChoices)
          : undefined;
      const until = request.op === "preview" ? Date.now() + 300000 : request.until;
      const proof = createHmac(
        "sha256",
        Buffer.from(hkdfSync("sha256", key(), workspaceId, "jarvis-import-preview", 32)),
      )
        .update(
          JSON.stringify([
            "import-preview-v4",
            native ?? null,
            hash(JSON.stringify(statement)),
            revision,
            Object.entries(request.journalChoices ?? {}),
            workspaceId,
            token,
            statement.source,
            statement.format,
            fingerprint,
            prior.map((b) => b.id),
            Object.entries(request.choices),
            labels,
            until,
          ]),
        )
        .digest("hex");
      if (request.op === "preview")
        return { ...result, journalReview: matches?.review, repeat: !!repeat, until, proof };
      if (
        until <= Date.now() ||
        !timingSafeEqual(Buffer.from(proof), Buffer.from(request.proof)) ||
        result.problems.length ||
        result.reviews.length ||
        matches?.review
      )
        return { error: "Preview again and resolve all matches before saving." };
      if (repeat) {
        await tx.importBatch.update({
          where: { workspaceId_id: { workspaceId, id: repeat.id } },
          data: { attempts: { increment: 1 } },
        });
        return { saved: 0 };
      }
      if (matches?.links.size && book.journal) {
        for (const row of book.journal) {
          const link = matches.links.get(row.id);
          if (link) row.supersededBy = link;
        }
        if (!(await writePlan(tx, workspaceId, revision, book)))
          return { error: "Journal changed. Preview again." };
      }
      const id = randomUUID();
      await tx.importBatch.create({
        data: {
          workspaceId,
          id,
          fingerprint,
          payload: seal(result.batch, [workspaceId, "import", id]),
          original: seal(request.content, [workspaceId, "statement", id]),
        },
      });
      return { saved: result.batch.entries.filter((r) => !r.duplicateOf).length };
    } catch (error) {
      if (error instanceof InvalidStatement) return { error: error.message };
      throw error;
    }
  });
}
export type Preview = Extract<Awaited<ReturnType<typeof ingestion>>, { proof: string }>;
