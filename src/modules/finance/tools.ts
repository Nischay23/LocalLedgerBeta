import { z } from "zod";
import { isMonth } from "@/lib/dates";
import { moneySchema } from "@/lib/money";
import { computeAlerts } from "./alerts";
import { summariseMonth, summariseRecentMonths } from "./cash-flow";
import { recentChanges } from "./changes";
import type { FinanceContext } from "./context";
import { dataQuality } from "./data-quality";
import { goalProgress } from "./goals";
import { computeNetWorth } from "./net-worth";
import { upcomingContributions, upcomingObligations } from "./obligations";
import { checkPurchase, computeAvailableToSpend } from "./safe-to-spend";

/**
 * Read-only finance tools for Assistant (docs/07: an explicit allow-list, no writes, no SQL, no
 * network, no money-moving functions). Every tool validates its input strictly, calls the same
 * deterministic services the Overview uses, and returns JSON-safe data with an as-of time.
 * Local callers use typed functions. The JSON boundary validates untyped tool requests.
 */
interface ToolDefinition<S extends z.ZodType> {
  name: string;
  description: string;
  input: S;
  run: (input: z.output<S>, ctx: FinanceContext) => unknown;
}

function defineTool<S extends z.ZodType>(tool: ToolDefinition<S>): ToolDefinition<S> {
  return tool;
}

const monthString = z.string().refine(isMonth, "must be YYYY-MM");

export const localTools = {
  computeNetWorth,
  goalProgress,
  summariseMonth,
  computeAvailableToSpend,
  checkPurchase,
  upcomingObligations,
  dataQuality,
} as const;

const tools = [
  defineTool({
    name: "get_net_worth",
    description:
      "Net worth (counted assets minus counted liabilities) with each line's source, as-of date, freshness and coverage status.",
    input: z.strictObject({}),
    run: (_input, ctx) => computeNetWorth(ctx),
  }),
  defineTool({
    name: "get_available_to_spend",
    description:
      "Available-to-spend using the approved formula, with every component, its source, as-of date, freshness, the horizon and a complete/incomplete status.",
    input: z.strictObject({}),
    run: (_input, ctx) => localTools.computeAvailableToSpend(ctx),
  }),
  defineTool({
    name: "check_purchase_affordability",
    description:
      "What-if for one purchase amount: available-to-spend before and after, whether it fits, and any shortfall. Guidance only; changes nothing.",
    input: z.strictObject({ amount: moneySchema }),
    run: ({ amount }, ctx) => localTools.checkPurchase(ctx, amount),
  }),
  defineTool({
    name: "get_upcoming_obligations",
    description:
      "Unpaid obligations and card statements due within a number of days, plus planned savings contributions.",
    input: z.strictObject({ withinDays: z.number().int().min(1).max(90).optional() }),
    run: ({ withinDays }, ctx) => ({
      obligations: localTools.upcomingObligations(ctx, withinDays),
      contributions: upcomingContributions(ctx, withinDays),
    }),
  }),
  defineTool({
    name: "get_cash_flow_summary",
    description:
      "Monthly income and expense summary. Give a month (YYYY-MM) for one month, or a number of recent months. Transfers and card payments are excluded.",
    input: z.strictObject({
      month: monthString.optional(),
      months: z.number().int().min(1).max(12).optional(),
    }),
    run: ({ month, months }, ctx) =>
      month !== undefined
        ? summariseMonth(ctx.dataset, month)
        : summariseRecentMonths(ctx, months ?? 4),
  }),
  defineTool({
    name: "get_goal_progress",
    description:
      "Progress, remaining amount, required monthly contribution and status for all goals or one goal.",
    input: z.strictObject({ goalId: z.string().min(1).optional() }),
    run: ({ goalId }, ctx) => {
      const all = goalProgress(ctx);
      return goalId === undefined ? all : all.filter((g) => g.goal.id === goalId);
    },
  }),
  defineTool({
    name: "get_data_freshness",
    description:
      "Freshness and connection state of every data source, plus coverage (which accounts have usable values).",
    input: z.strictObject({}),
    run: (_input, ctx) => localTools.dataQuality(ctx),
  }),
  defineTool({
    name: "get_recent_changes",
    description:
      "What changed recently: balance and valuation movements between the latest two observations of each account.",
    input: z.strictObject({
      limit: z.number().int().min(1).max(20).optional(),
      withinDays: z.number().int().min(1).max(365).optional(),
    }),
    run: ({ limit, withinDays }, ctx) =>
      recentChanges(ctx, {
        ...(limit !== undefined ? { limit } : {}),
        ...(withinDays !== undefined ? { withinDays } : {}),
      }),
  }),
  defineTool({
    name: "get_alerts",
    description:
      "Deterministic alerts with rule id, explanation and trigger values, optionally filtered by severity.",
    input: z.strictObject({ severity: z.enum(["danger", "warning", "info"]).optional() }),
    run: ({ severity }, ctx) => {
      const all = computeAlerts(ctx);
      return severity === undefined ? all : all.filter((a) => a.severity === severity);
    },
  }),
] as const;

export type FinanceToolName = (typeof tools)[number]["name"];

export const FINANCE_TOOL_NAMES: readonly FinanceToolName[] = tools.map((t) => t.name);

export interface FinanceToolInfo {
  name: FinanceToolName;
  description: string;
  /** JSON Schema of the accepted input, for function-calling models. */
  inputSchema: unknown;
}

export function listFinanceTools(): FinanceToolInfo[] {
  return tools.map((t) => ({
    name: t.name,
    description: t.description,
    inputSchema: z.toJSONSchema(t.input, { io: "input" }),
  }));
}

export type ToolResult =
  | { ok: true; tool: FinanceToolName; asOf: string; result: unknown }
  | {
      ok: false;
      error: { code: "unknown_tool" | "invalid_input" | "tool_failed"; message: string };
    };

/**
 * Runs one allow-listed tool. Unknown names and invalid input are rejected; nothing outside the
 * list can be called. The result is round-tripped through JSON so it is guaranteed serialisable
 * (money becomes {"amount_minor","currency"}).
 */
export function runFinanceTool(name: string, rawInput: unknown, ctx: FinanceContext): ToolResult {
  const tool = tools.find((t) => t.name === name);
  if (!tool)
    return { ok: false, error: { code: "unknown_tool", message: `Unknown tool: ${name}` } };
  const parsed = tool.input.safeParse(rawInput ?? {});
  if (!parsed.success) {
    return {
      ok: false,
      error: {
        code: "invalid_input",
        message: parsed.error.issues
          .map((i) => `${i.path.join(".") || "input"}: ${i.message}`)
          .join("; "),
      },
    };
  }
  try {
    const output = (tool.run as (input: unknown, c: FinanceContext) => unknown)(parsed.data, ctx);
    return {
      ok: true,
      tool: tool.name,
      asOf: ctx.now,
      result: JSON.parse(JSON.stringify(output)) as unknown,
    };
  } catch (error) {
    return {
      ok: false,
      error: {
        code: "tool_failed",
        message: error instanceof Error ? error.message : "Tool failed",
      },
    };
  }
}
