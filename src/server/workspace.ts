import { assistantCommand } from "@/modules/jarvis/action-contracts";
import { dailyBriefing } from "@/modules/jarvis/briefing";
import { reviewAction } from "./review-action";
import { reconcile } from "@/modules/connectors/reconcile";
import { privateHome } from "./private";
import { withJournal, statementMatches } from "@/modules/finance/journal";
import { connections } from "./connectors";
import { connectorCommand } from "@/modules/connectors/contracts";
import { research } from "@/modules/jarvis/research";
import { unify, mapping } from "@/modules/imports/unify";
import { portfolio } from "@/modules/portfolio/engine";
import { planning } from "@/modules/planning/plan";
import { planningCommand } from "@/modules/planning/contracts";
import { readPlan, savePlan } from "./planning";
import { bookSchema, editSchema, edit } from "@/modules/portfolio/book";
import { answer, title, asksForVault } from "@/modules/jarvis/private";
import { gateway, modes, providers } from "./gateway";
import { ledgerRows } from "@/modules/finance/ledger";
import { isDate as validDay } from "@/lib/dates";
import { pageRows } from "@/modules/finance/ledger-page";
import { batches, importHistory } from "./imports";
import { randomUUID } from "node:crypto";
import { open, seal } from "./crypto";
import type { Reply } from "@/modules/jarvis/respond";
import { z } from "zod";
import { demoContext } from "@/lib/demo";
import { istDate } from "@/lib/dates";
import { loadDataset } from "@/modules/finance/schema";
import { summariseRecentMonths } from "@/modules/finance/cash-flow";
import { computeNetWorth } from "@/modules/finance/net-worth";
import { computeAvailableToSpend } from "@/modules/finance/safe-to-spend";
import { formatMoney } from "@/lib/money";

import { withinWorkspace, allow, Throttled, digest, lockAccount } from "./auth";
import type { Transaction } from "./db";

const questions = {
  available: "How much can I spend?",
  bills: "Summarise my obligations",
  freshness: "Which sources are stale?",
};
export const action = z.discriminatedUnion("op", [
  editSchema,
  planningCommand,
  assistantCommand,
  connectorCommand,
  z.strictObject({
    op: z.literal("read"),
    screen: z.enum(["transactions", "overview", "imports", "other", "jarvis"]).optional(),
  }),
  z
    .strictObject({
      op: z.literal("chat"),
      question: z.string().trim().min(1).max(240),
      mode: modes,
      consent: z.boolean(),
      destination: z.string().max(260).optional(),
      parent: z.uuid().optional(),
    })
    .refine((v) => v.mode !== "cloud" && !v.consent && !v.destination),
  z.strictObject({
    op: z.literal("upload"),
    document: z
      .string()
      .max(8192)
      .regex(
        /^SYNTHETIC DEMO DATA\r?\n(?:Demo (?:invoice|receipt|policy|statement) [A-Z]{1,6}(?:\r?\n|$))+$/,
      ),
  }),
  z.strictObject({ op: z.literal("download"), id: z.uuid() }),
  z.strictObject({ op: z.literal("removeDocument"), id: z.uuid() }),
  z.strictObject({ op: z.literal("ask"), topic: z.enum(["available", "bills", "freshness"]) }),
  z.strictObject({ op: z.literal("pin"), id: z.uuid(), pinned: z.boolean() }),
  z.strictObject({ op: z.literal("delete"), id: z.uuid() }),
]);

export class Missing extends Error {}
export class RevisionConflict extends Error {}

function workspaceClock(dataset: { datasetId: string }) {
  return dataset.datasetId === "personal"
    ? istDate(new Date().toISOString()) + "T00:00:00+05:30"
    : demoContext.now;
}

export async function finance(
  tx: Transaction,
  workspaceId: string,
  snapshot?: {
    records: Awaited<ReturnType<typeof batches>>;
    plan: Awaited<ReturnType<typeof readPlan>>;
  },
) {
  const where = { workspaceId };
  const source = await tx.sourceRecord.findUniqueOrThrow({ where });
  const accounts = await tx.account.findMany({ where, orderBy: { id: "asc" } });
  const transactions = await tx.ledgerEntry.findMany({ where, orderBy: { id: "asc" } });
  const seed = loadDataset({
    ...open<Record<string, unknown>>(source.snapshot, [workspaceId, "source"]),
    accounts: accounts.map(({ id, details }) => ({
      ...open<Record<string, unknown>>(details, [workspaceId, "account", id]),
      id,
    })),
    transactions: transactions.map(({ id, accountId, details }) => ({
      ...open<Record<string, unknown>>(details, [workspaceId, "entry", id, accountId]),
      id,
      accountId,
    })),
  });
  const plan = snapshot?.plan ?? (await readPlan(tx, workspaceId));
  const statements = (snapshot?.records ?? (await batches(tx, workspaceId, plan))).filter(
    (r) => !r.voidedAt,
  );
  const unified = unify(
    seed,
    statements.map((x) => x.batch),
  );
  const { book, revision } = await readBook(tx, workspaceId);
  return planning(
    portfolio(withJournal(unified, plan.book.journal ?? []), book, revision),
    plan.book,
    plan.revision,
    workspaceClock(seed),
    digest(JSON.stringify([workspaceId, ...statements.map((r) => r.id)])),
  );
}

async function readBook(tx: Transaction, workspaceId: string) {
  const row = await tx.portfolioBook.findUnique({ where: { workspaceId } });
  const revision = row?.revision ?? 0;
  const book = bookSchema.parse(
    row
      ? open(row.payload, [workspaceId, "portfolio", String(revision)])
      : { events: [], watch: [] },
  );
  return { book, revision };
}

async function workspaceAnswer(
  tx: Transaction,
  workspaceId: string,
  prompt: string,
  ctx: Parameters<typeof answer>[1],
  previous?: Reply,
) {
  // Only use timestamps. The vault payload is never read by the agent.
  const dates = asksForVault(prompt)
    ? (
        await tx.vaultDocument.findMany({
          where: { workspaceId },
          select: { createdAt: true },
          orderBy: { createdAt: "desc" },
        })
      ).map((row) => row.createdAt.toISOString())
    : undefined;
  return answer(prompt, ctx, previous, dates);
}

type Chat = Extract<z.output<typeof action>, { op: "chat" }>;
export async function prepareChat(token: string | undefined, request: Chat) {
  const snapshot = await withinWorkspace(token, async (tx, workspaceId) => {
    await allow("workspace:" + workspaceId, 100, tx);
    let previous: Reply | undefined;
    if (request.parent) {
      const row = await tx.conversation.findUnique({
        where: { workspaceId_id: { workspaceId, id: request.parent } },
      });
      if (!row) return null;
      previous = open<{ reply: Reply }>(row.reply, [workspaceId, "conversation", row.id]).reply;
    }
    if (request.mode !== "offline") await allow("gateway:" + workspaceId, 20, tx);
    const dataset = await finance(tx, workspaceId);
    const ctx = { ...demoContext, dataset, now: workspaceClock(dataset) };
    return {
      ctx,
      workspaceId,
      reply: await workspaceAnswer(tx, workspaceId, request.question, ctx, previous),
    };
  });
  if (!snapshot) throw new Missing();
  return async (
    emit?: (text: string) => void,
    signal?: AbortSignal,
    generation?: (active: boolean) => void,
  ) => {
    const { reply, ctx } = snapshot;
    signal?.throwIfAborted();
    emit?.(reply.observation);
    const sent = new Set<string>();
    const preview = (lens: Parameters<typeof research>[2]) => {
      if (!emit || signal?.aborted || sent.has(lens)) return;
      sent.add(lens);
      const insight = research(structuredClone(reply), ctx, lens);
      if (insight) emit(insight);
    };
    const plan = await gateway(request.mode, reply.topic, {
      consent: request.consent,
      destination: request.destination,
      signal,
      preview,
      ...(generation ? { generation } : {}),
    });
    signal?.throwIfAborted();
    // The richer stream is opt-in. Only release locally calculated, allowlisted checks.
    if (generation) plan?.forEach(preview);
    return commit(token, request, { workspaceId: snapshot.workspaceId, reply, plan, signal });
  };
}

export async function workspace(token: string | undefined, request: z.output<typeof action>) {
  if (request.op === "chat") return (await prepareChat(token, request))();
  return commit(token, request);
}

function rowsForDisplay(dataset: Parameters<typeof ledgerRows>[0]) {
  return ledgerRows(dataset).map((t) => ({
    id: t.id,
    account: t.account.name,
    day: t.postedDate,
    description: t.description,
    category: t.category ?? null,
    amount: t.amount.toJSON(),
    kind: t.kind,
    excluded:
      !!t.supersededBy ||
      t.status !== "posted" ||
      t.kind === "transfer" ||
      t.kind === "card_payment",
  }));
}

export const ledgerRequest = z
  .strictObject({
    op: z.literal("ledgerPage"),
    from: z.string().refine(validDay).optional(),
    to: z.string().refine(validDay).optional(),
    category: z.string().trim().min(1).max(160).optional(),
    query: z.string().max(80),
    kind: z.enum(["", "income", "expense", "transfer", "refund", "card_payment"]),
    offset: z.number().int().min(0).max(5000),
    limit: z.union([z.literal(10), z.literal(20)]),
    version: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .refine((r) => !r.from || !r.to || r.from <= r.to);
export function readLedgerPage(token: string | undefined, request: z.output<typeof ledgerRequest>) {
  return withinWorkspace(token, async (tx, workspaceId) => {
    const rows = rowsForDisplay(await finance(tx, workspaceId));
    if (request.version !== digest(JSON.stringify([workspaceId, rows])))
      throw new RevisionConflict();
    return pageRows(rows, request.query, request.kind, request.offset, request.limit, request);
  });
}

function statementRows(loaded: Awaited<ReturnType<typeof batches>>) {
  return loaded
    .filter((r) => !r.voidedAt)
    .flatMap(({ batch }) =>
      batch.entries
        .filter((row) => !row.duplicateOf)
        .map((row) => ({
          id: mapping(batch).id + "/" + row.key,
          day: row.date,
          amount: { amount_minor: row.minor },
        })),
    );
}

async function commit(
  token: string | undefined,
  request: z.output<typeof action>,
  prepared?: {
    workspaceId: string;
    reply: Reply;
    plan: Awaited<ReturnType<typeof gateway>>;
    signal: AbortSignal | undefined;
  },
) {
  return withinWorkspace(token, async (tx, workspaceId, expiresAt) => {
    if (prepared && prepared.workspaceId !== workspaceId) throw new Missing();
    if (request.op !== "read" && !prepared) await allow("workspace:" + workspaceId, 100, tx);
    let loaded: Awaited<ReturnType<typeof batches>> | undefined;
    const sandboxOnly =
      request.op === "portfolio" ||
      (request.op === "connector" && request.action.kind !== "revoke") ||
      (request.op === "planning" && request.change.type === "verify");
    const personalOnly =
      request.op === "planning" &&
      ["register", "unregister", "broker", "removeBroker", "startOwner"].includes(
        request.change.type,
      );
    if (sandboxOnly || personalOnly) {
      const source = await tx.sourceRecord.findUniqueOrThrow({ where: { workspaceId } });
      const personal =
        open<{ datasetId: string }>(source.snapshot, [workspaceId, "source"]).datasetId ===
        "personal";
      if (personal !== personalOnly) return null;
    }
    if (request.op === "assistant") {
      await lockAccount(tx, "journal:" + workspaceId);
      const draft = request.draft;
      if (draft.type === "expense") {
        loaded = await batches(tx, workspaceId);
        if (statementMatches(draft, statementRows(loaded)).length) return new RevisionConflict();
      }
      const result = await reviewAction(tx, workspaceId, token, request);
      if (result === "conflict") return new RevisionConflict();
      if (result === "invalid") return null;
      if (result !== "saved") return { review: result };
    }
    if (request.op === "planning") {
      await lockAccount(tx, "journal:" + workspaceId);
      const change = request.change;
      if (change.type === "startOwner") {
        if (!privateHome() || request.revision !== 0) return null;
        const where = { workspaceId };
        if (
          (await tx.importBatch.count({ where })) ||
          (await tx.account.count({ where })) ||
          (await tx.ledgerEntry.count({ where })) ||
          (await tx.conversation.count({ where })) ||
          (await tx.vaultDocument.count({ where })) ||
          (await tx.portfolioBook.count({ where })) ||
          (await tx.connectorBook.count({ where }))
        )
          return null;
      }
      if (change.type === "capture" || change.type === "record") {
        loaded = await batches(tx, workspaceId);
        const expected = statementMatches(change, statementRows(loaded));
        if (JSON.stringify(expected) !== JSON.stringify(request.reviewedStatements ?? []))
          return new RevisionConflict();
      }
      const outcome = await savePlan(tx, token, workspaceId, request);
      if (outcome === "conflict") return new RevisionConflict();
      if (!outcome) return null;
    }
    const changedLinks =
      request.op === "connector" ? await connections(tx, workspaceId, request) : null;
    if (request.op === "connector" && !changedLinks) return null;
    if (
      request.op === "portfolio" ||
      (request.op === "connector" && "portfolioRevision" in request.action)
    ) {
      const { book, revision } = await readBook(tx, workspaceId);
      let next;
      try {
        if (request.op === "portfolio") {
          if (revision !== request.revision) return null;
          next = edit(book, request.change);
        } else {
          if (
            !changedLinks ||
            !("portfolioRevision" in request.action) ||
            request.action.portfolioRevision !== revision
          )
            throw Error();
          next = reconcile(book, changedLinks, request);
        }
      } catch {
        throw new Missing();
      }
      const data = {
        revision: revision + 1,
        payload: seal(next, [workspaceId, "portfolio", String(revision + 1)]),
      };
      const result =
        revision === 0
          ? await tx.portfolioBook.createMany({
              data: [{ workspaceId, ...data }],
              skipDuplicates: true,
            })
          : await tx.portfolioBook.updateMany({ where: { workspaceId, revision }, data });
      if (!result.count) throw new Missing();
    }
    if (request.op === "upload") {
      // Serialize against first-use activation. Its eligibility check also counts vault rows.
      await lockAccount(tx, "journal:" + workspaceId);
      if ((await readPlan(tx, workspaceId)).book.ownerSince) throw new Missing();
      if ((await tx.vaultDocument.count({ where: { workspaceId } })) >= 20) throw new Throttled();
      const id = randomUUID();
      await tx.vaultDocument.create({
        data: { workspaceId, id, payload: seal(request.document, [workspaceId, "document", id]) },
      });
    }
    if (request.op === "download") {
      const row = await tx.vaultDocument.findUnique({
        where: { workspaceId_id: { workspaceId, id: request.id } },
      });
      if (!row) return null;
      return { document: open<string>(row.payload, [workspaceId, "document", row.id]) };
    }
    if (request.op === "removeDocument") {
      const removed = await tx.vaultDocument.deleteMany({ where: { workspaceId, id: request.id } });
      if (!removed.count) return null;
    }
    if (request.op === "pin" || request.op === "delete") {
      const where = { workspaceId, id: request.id };
      const result =
        request.op === "pin"
          ? await tx.conversation.updateMany({ where, data: { pinned: request.pinned } })
          : await tx.conversation.deleteMany({ where });
      if (!result.count) return null;
    }
    // Read the journal and the status of the imports that replace it from one revision.
    const plan = await readPlan(tx, workspaceId);
    const records =
      loaded?.map((r) => ({
        ...r,
        canUndo: r.canUndo && plan.book.voidUndo?.revision === plan.revision,
      })) ?? (await batches(tx, workspaceId, plan));
    const dataset = await finance(tx, workspaceId, { records, plan }).catch((error) => {
      // Reject invalid lot histories by rolling back the entire edit.
      if (request.op === "portfolio" || request.op === "connector") throw new Missing();
      throw error;
    });
    const ctx = { ...demoContext, dataset, now: workspaceClock(dataset) };
    if (request.op === "ask" || request.op === "chat") {
      let previous: Reply | undefined;
      if (request.op === "chat" && request.parent) {
        const row = await tx.conversation.findUnique({
          where: { workspaceId_id: { workspaceId, id: request.parent } },
        });
        if (!row) return null;
        previous = open<{ reply: Reply }>(row.reply, [workspaceId, "conversation", row.id]).reply;
      }
      const prompt = request.op === "ask" ? questions[request.topic] : request.question;
      const reply = await workspaceAnswer(tx, workspaceId, prompt, ctx, previous);
      // Only the canonical topic and deterministic answer are retained.
      const question = request.op === "ask" ? prompt : title(reply);
      if (request.op === "chat" && request.mode !== "offline") {
        if (!prepared || JSON.stringify(reply) !== JSON.stringify(prepared.reply))
          throw new Missing();
        if (prepared.plan) {
          for (const lens of prepared.plan) research(reply, ctx, lens);
        }
        reply.assumptions += reply.insights?.length
          ? " Checks selected by the " + request.mode + " model and calculated locally."
          : " Model unavailable or skipped. Answered offline.";
      }
      const id = randomUUID();
      prepared?.signal?.throwIfAborted();
      await tx.conversation.create({
        data: {
          workspaceId,
          id,
          question: "sealed",
          reply: seal({ question, reply }, [workspaceId, "conversation", id]),
        },
      });
    }
    const screen = request.op === "read" ? request.screen : undefined;
    const history = await tx.conversation.findMany({
      where: { workspaceId },
      select: { id: true, question: true, reply: true, pinned: true, createdAt: true },
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      take: screen && screen !== "jarvis" ? 1 : 50,
    });
    // Pins reorder the visible window. They must never displace a new answer.
    history.sort((a, b) => Number(b.pinned) - Number(a.pinned));
    const connectors = changedLinks ?? (await connections(tx, workspaceId));
    if (!connectors) throw new Missing();
    const net = computeNetWorth(ctx);
    const available = computeAvailableToSpend(ctx);
    if (
      request.op === "planning" &&
      request.change.type === "cash" &&
      (!dataset.plan.cash.review || dataset.plan.cash.review.payday <= istDate(ctx.now))
    )
      throw new Missing();
    const unknown =
      dataset.datasetId === "personal" &&
      (!dataset.plan.cash.review || available.status !== "complete");
    prepared?.signal?.throwIfAborted();
    const rows =
      !screen || screen === "overview" || screen === "transactions" ? rowsForDisplay(dataset) : [];
    const page = screen && rows.length > 20 ? pageRows(rows, "", "", 0, 20) : undefined;
    return {
      expiresAt,
      personal: dataset.datasetId === "personal",
      privateHome: privateHome(),
      cashFlow: summariseRecentMonths(ctx).map((m) => ({
        month: m.month,
        net: m.net.toJSON(),
        income: m.income.toJSON(),
        expenses: m.netExpenses.toJSON(),
        unmatched: m.unbalancedLinks.length,
        duplicates: m.unresolvedDuplicates,
        excluded: m.excluded,
      })),
      accounts: dataset.accounts.length,
      entries: dataset.transactions.length,
      netWorth:
        dataset.datasetId === "personal" && !net.lines.some((l) => l.value !== null)
          ? "Unknown"
          : formatMoney(net.netWorth),
      netStatus: net.status,
      assets: formatMoney(net.assets),
      liabilities: formatMoney(net.liabilities),
      available: unknown ? "Unknown" : formatMoney(available.amount),
      availableStatus: unknown ? "incomplete" : available.status,
      asOf: ctx.now,
      imports:
        !screen || screen === "imports"
          ? importHistory(records)
          : records.filter((r) => !r.voidedAt).map(({ id }) => ({ id })),
      providers: providers(),
      briefing:
        (!screen || screen === "overview") && dataset.datasetId === "personal"
          ? dailyBriefing(ctx, dataset.plan)
          : undefined,
      portfolio: dataset.portfolio,
      plan: dataset.plan,
      connectors,
      positions: net.lines.map((l) => ({
        id: l.accountId,
        kind: l.accountKind,
        amount: l.counted ? (l.value?.toJSON() ?? null) : null,
        observedAt: l.observedAt,
        source: l.sourceLabel,
        name: l.name,
        value: l.value ? formatMoney(l.value) : "Unpriced",
        side: l.side,
        freshness: l.freshness.status,
      })),
      warnings: [
        ...new Set(
          [...net.issues, ...available.issues]
            .map((i) => i.message)
            .concat(
              dataset.sources
                .filter((s) => s.id.startsWith("statement/") && s.note)
                .map((s) => s.name + " · " + s.note),
            ),
        ),
      ],
      ledger: page?.rows ?? rows,
      ledgerWindow: page && {
        count: page.count,
        ...(screen === "transactions"
          ? {
              months: page.months,
              categories: [
                ...new Set(rows.flatMap((r) => (r.category ? [r.category] : []))),
              ].sort(),
            }
          : {}),
        net: page.net,
        version: digest(JSON.stringify([workspaceId, rows])),
      },
      // Keep every date and signed amount for duplicate checks beyond the visible page.
      matchIndex:
        page && screen === "transactions"
          ? rows.map(({ id, day, amount }) => ({ id, day, amount }))
          : undefined,
      documents: await tx.vaultDocument.findMany({
        where: { workspaceId },
        select: { id: true, createdAt: true },
        orderBy: { createdAt: "desc" },
      }),
      history: history.map(({ id, pinned, reply, createdAt }) => ({
        createdAt,
        id,
        pinned,
        ...open<{ question: string; reply: Reply }>(reply, [workspaceId, "conversation", id]),
      })),
    };
  }).then((result) => {
    // Commit the attempt counter even when no record matched.
    if (result instanceof RevisionConflict) throw result;
    if (result === null) throw new Missing();
    return result;
  });
}
