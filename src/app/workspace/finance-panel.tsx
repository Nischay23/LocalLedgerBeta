import dynamic from "next/dynamic";
import type { Plan } from "@/modules/planning/plan";
import { Orb } from "@/components/ui/art";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { AudioLines, ArrowUpRight, X } from "lucide-react";
import { useSearchTerm } from "@/components/use-search";
import { useLedgerPage } from "./use-ledger-page";
import type { LedgerIndex, LedgerPage, LedgerRow } from "@/modules/finance/ledger-page";
import { Money, formatMoney, type MoneyJSON } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { Answer, ReplySummary } from "@/components/jarvis/chat";
import type { Reply } from "@/modules/jarvis/respond";
import { formatDate, istDate, formatInstantIST } from "@/lib/dates";

const ActionReview = dynamic(() => import("./action-review").then((m) => m.ActionReview), {
  loading: () => <p role="status">Opening review…</p>,
});
const card = "rounded-lg border border-line bg-surface p-2 space-y-1";
const field = "min-h-[44px] max-w-full rounded-md border border-muted bg-canvas px-1";
export type FinanceView = {
  plan: Plan;
  providers: { ollama: boolean; local: boolean; cloud: string | null };
  warnings: string[];
  positions: {
    id: string;
    kind: string;
    amount: MoneyJSON | null;
    source: string;
    observedAt: string | null;
    name: string;
    side: string;
    value: string;
    freshness: string;
  }[];
  ledger: LedgerRow[];
  matchIndex?: LedgerIndex[];
  ledgerWindow?: {
    months?: LedgerPage["months"];
    categories?: string[];
    count: number;
    net: MoneyJSON;
    version: string;
  };
  history: { id: string; question: string; reply: Reply; pinned: boolean; createdAt: string }[];
};
export function PrivateLedger({ view }: { view: FinanceView }) {
  const [query, setQuery] = useState("");
  const { offset, setOffset, rows, count, net, pending, failed } = useLedgerPage(
    view,
    query,
    "",
    10,
  );
  return (
    <>
      <details className={card}>
        <summary className="cursor-pointer font-semibold">
          Accounts and coverage · {view.warnings.length} notices
        </summary>
        {view.warnings.map((w) => (
          <p key={w} className="text-caption text-muted">
            {w}
          </p>
        ))}
        {view.positions.map((p) => (
          <div
            className="flex flex-wrap justify-between gap-1 border-t border-line py-1"
            key={p.name}
          >
            <span>
              {p.name} · {p.side} · {p.freshness}
            </span>
            <span className="tabular-nums">{p.value}</span>
          </div>
        ))}
      </details>
      <details className={card}>
        <summary className="cursor-pointer font-semibold">
          Private ledger · {view.ledgerWindow?.count ?? view.ledger.length}{" "}
          {(view.ledgerWindow?.count ?? view.ledger.length) === 1 ? "row" : "rows"}
        </summary>
        <label className="block">
          Search recorded activity
          <input
            className={field + " block w-full"}
            type="search"
            maxLength={80}
            placeholder="Account, date, type, category or description"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setOffset(0);
            }}
          />
        </label>
        <p role="status">
          {net ? (
            <>
              {count} matches · Net cash flow {formatMoney(Money.fromJSON(net))}
            </>
          ) : pending ? (
            "Searching ledger…"
          ) : (
            "Ledger changed or unavailable. Reload to refresh."
          )}
        </p>
        {!pending && !failed && !rows.length && (
          <p className="empty-message">No matching records. Try a shorter search.</p>
        )}
        {rows.map((r) => (
          <div
            key={r.id}
            className="flex flex-wrap justify-between gap-1 border-t border-line py-1"
          >
            <span>
              {r.account} · {formatDate(r.day)}
              <span className="block text-caption text-muted">
                {r.description} · {r.kind.replaceAll("_", " ")}
                {r.category && " · " + r.category} {r.excluded && "· Excluded from cash flow"}
              </span>
            </span>
            <span className="tabular-nums">{formatMoney(Money.fromJSON(r.amount))}</span>
          </div>
        ))}
        <div className="flex flex-wrap gap-1">
          <Button
            disabled={offset === 0}
            variant="secondary"
            onClick={() => setOffset(offset - 10)}
          >
            Previous rows
          </Button>
          <Button
            variant="secondary"
            disabled={offset + 10 >= count}
            onClick={() => setOffset(offset + 10)}
          >
            Next rows
          </Button>
        </div>
      </details>
    </>
  );
}
type Props = {
  view: FinanceView;
  busy: boolean;
  run: (
    body: { op: string; [key: string]: unknown },
    progress?: {
      failed: () => void;
      generation: (active: boolean) => void;
      update: (text: string) => void;
      signal: AbortSignal;
    },
  ) => Promise<unknown>;
};
const desktop = () => matchMedia("(min-width: 1220px)").matches;
function subscribe(change: () => void) {
  const query = matchMedia("(min-width: 1220px)");
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
}
export function HomeJarvis(props: Props & { sheetOnly?: boolean; overview?: boolean }) {
  const wide = useSyncExternalStore(subscribe, desktop, () => false);
  const sheet = useRef<HTMLDialogElement>(null);
  const [opened, setOpened] = useState(false);
  if (props.sheetOnly ? wide && props.overview : !wide) return null;
  const panel = <Assistant {...props} compact docked />;
  if (wide && !props.sheetOnly)
    return (
      <aside className="home-jarvis" aria-label="Assistant assistant">
        {panel}
      </aside>
    );
  return (
    <>
      <button
        type="button"
        className="open-core"
        aria-label="Open Assistant panel"
        aria-haspopup="dialog"
        onClick={() => {
          setOpened(true);
          sheet.current?.showModal();
        }}
      >
        <AudioLines size={21} aria-hidden />
      </button>
      <dialog
        aria-label="Assistant assistant"
        className="jarvis-sheet"
        ref={sheet}
        onClose={() => setOpened(false)}
      >
        <button
          className="close-core"
          type="button"
          aria-label="Close Assistant panel"
          onClick={() => sheet.current?.close()}
        >
          <X size={20} aria-hidden />
        </button>
        {opened && panel}
      </dialog>
    </>
  );
}
export function Assistant({
  view,
  busy,
  run,
  compact = false,
  docked = false,
}: Props & { compact?: boolean; docked?: boolean }) {
  const [thinking, setThinking] = useState(false);
  const [failed, setFailed] = useState(false);
  const stop = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      stop.current?.abort();
    },
    [],
  );
  const [actions, showActions] = useState(false);
  const [pendingReview, pending] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [search, setSearch] = useState("");
  const [stream, setStream] = useState<AbortController | null>(null);
  const [preview, setPreview] = useState<string[]>([]);
  const [question, setQuestion] = useState("");
  const [mode, setMode] = useState<string>(() => {
    try {
      const saved = localStorage.getItem("jarvis-analysis");
      if (
        saved === "offline" ||
        ((saved === "local" || saved === "ollama") && view.providers[saved])
      )
        return saved;
    } catch {
      /* storage blocked */
    }
    return view.providers.local && compact ? "local" : "offline";
  });
  const [context, setContext] = useState("latest");
  const latest = [...view.history].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const parent = context === "latest" ? latest : view.history.find((h) => h.id === context);
  const canSend = !pendingReview;
  const state = thinking
    ? "thinking"
    : failed
      ? "error"
      : !stream && !canSend
        ? "approval"
        : "idle";
  const composer = useRef<HTMLInputElement>(null);
  const term = useSearchTerm(search).trim().toLowerCase();
  const matches = view.history.filter((h) =>
    (h.question + " " + h.reply.observation).toLowerCase().includes(term),
  );
  if (compact) matches.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return (
    <>
      <section id="ask" className={"jarvis-stage reactor-chat " + card}>
        <div className="core-head">
          <h2 className="text-lead font-semibold">{docked ? "Assistant" : "Ask Assistant"}</h2>
          <span className="core-status" role="status">
            {thinking
              ? "Thinking"
              : failed
                ? "Request failed"
                : stream
                  ? "Checking sources"
                  : pendingReview
                    ? "Review needed"
                    : "Ready"}
          </span>
          {docked && (
            <Link href="/jarvis" aria-label="Open full Assistant">
              <ArrowUpRight size={17} aria-hidden />
            </Link>
          )}
        </div>
        <Orb state={state} />
        {stream && (
          <div className="live-reply">
            <div
              role="log"
              aria-label="Reply in progress"
              aria-live="polite"
              aria-relevant="additions"
            >
              {!preview.length && <p>Reading your workspace…</p>}
              {preview.map((text, index) => (
                <p key={index} className="tabular-nums">
                  {text}
                </p>
              ))}
            </div>
            <Button variant="secondary" onClick={() => stream.abort()}>
              Stop
            </Button>
          </div>
        )}
        {docked &&
          !stream &&
          !failed &&
          (latest ? (
            <div className="last-reply">
              <small>Last answer · {formatInstantIST(latest.createdAt)}</small>
              <ReplySummary reply={latest.reply} />
              <Link href="/jarvis">How I got this →</Link>
            </div>
          ) : (
            <p className="first-reply">
              Ask about a bill, a goal or your spending. I’ll show the records behind my answer.
            </p>
          ))}
        <p className="chat-hint text-caption text-muted">
          Finance only · Answers saved · Never enter credentials
        </p>
        <form
          className="space-y-1"
          onSubmit={(e) => {
            e.preventDefault();
            if (!question.trim() || busy || !canSend) return;
            const controller = new AbortController();
            stop.current = controller;
            setStream(controller);
            setFailed(false);
            setPreview([]);
            void run(
              {
                op: "chat",
                question,
                mode,
                consent: false,
                ...(parent ? { parent: parent.id } : {}),
              },
              {
                signal: controller.signal,
                generation: setThinking,
                failed: () => setFailed(true),
                update: (text) => setPreview((items) => [...items, text]),
              },
            ).finally(() => {
              stop.current = null;
              setThinking(false);
              setStream(null);
              setPreview([]);
            });
            setQuestion("");
            setSearch("");
            setContext("latest");
          }}
        >
          <label className="block">
            <span className={compact ? "sr-only" : ""}>Financial question</span>
            <input
              ref={composer}
              autoComplete="off"
              className={field + " block w-full"}
              value={question}
              onChange={(e) => {
                setQuestion(e.target.value);
                setFailed(false);
              }}
              required
              maxLength={240}
              disabled={busy}
              placeholder="What did I spend last month?"
            />
          </label>
          <details className="chat-settings" open={compact ? undefined : true}>
            <summary>
              Options · {mode === "offline" ? "Offline" : "Local model"}
              {parent ? " · Follow-up" : ""}
            </summary>
            <div className="model-options flex flex-wrap items-end gap-1">
              <label className="min-w-0">
                Follow up on
                <select
                  className={field + " block"}
                  value={context}
                  onChange={(e) => {
                    setContext(e.target.value);
                  }}
                >
                  <option value="latest">Latest answer</option>
                  <option value="none">New question</option>
                  {view.history.map((h, i) => (
                    <option key={h.id} value={h.id}>
                      {compact
                        ? "Answer " + (i + 1) + " · " + formatDate(istDate(h.createdAt))
                        : h.question + " · " + formatInstantIST(h.createdAt)}
                    </option>
                  ))}
                </select>
              </label>
              {compact && parent && (
                <p className="w-full break-words text-caption text-muted" aria-live="polite">
                  Following up on {parent.question} · {formatInstantIST(parent.createdAt)}
                </p>
              )}
              <label className="min-w-0">
                Analysis provider
                <select
                  className={field + " block"}
                  disabled={busy}
                  value={mode}
                  onChange={(e) => {
                    setMode(e.target.value);
                  }}
                >
                  <option value="offline">Offline</option>
                  {view.providers.local && <option value="local">Local model</option>}
                  {view.providers.ollama && <option value="ollama">Ollama · local</option>}
                </select>
              </label>
            </div>
          </details>
          <Button
            className="send-question"
            type="submit"
            disabled={busy || !canSend || !question.trim()}
          >
            Ask Assistant
          </Button>
        </form>
        <div className="jarvis-ideas flex flex-wrap gap-1">
          {Object.entries({
            available: "Spending room",
            bills: "Upcoming bills",
            freshness: "Source freshness",
          }).map(([topic, label]) => (
            <Button
              key={topic}
              variant="secondary"
              disabled={busy}
              onClick={() => run({ op: "ask", topic })}
            >
              {label}
            </Button>
          ))}
          {compact && (
            <Button variant="ghost" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
              {expanded ? "Fewer ideas" : "More ideas"}
            </Button>
          )}
          {(!compact || expanded) &&
            [
              "Compare spending last month",
              "Check my insurance gaps",
              "Upcoming renewals",
              "Review my retirement plan",
              "My loan payoff",
              "Last month’s income",
              "Monthly report",
              "My budgets",
              "What documents do I have?",
              "Net worth",
              "Investments",
              "Goals",
              "Can I afford ₹3,500?",
            ].map((q) => (
              <Button
                key={q}
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  setQuestion(q);
                }}
              >
                {q}
              </Button>
            ))}
        </div>
        {!docked && compact && (
          <div className="change-tools">
            <Button
              variant="ghost"
              aria-expanded={actions}
              disabled={busy}
              onClick={() => {
                showActions(!actions);
                pending(false);
              }}
            >
              {actions ? "Close actions" : "Plan a change"}
            </Button>
            {actions && <ActionReview plan={view.plan} run={run} busy={busy} pending={pending} />}
          </div>
        )}
      </section>
      {!docked && (
        <div className="saved-replies">
          <div className="history-heading">
            <h2 className="font-semibold">
              {compact ? "Saved answers" : "Saved answers · newest 50 with pins first"}
            </h2>
            {compact && view.history.length > 1 && (
              <input
                className={field + " w-full"}
                type="search"
                aria-label="Search answers"
                placeholder="Search saved answers"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            )}
          </div>
          {!compact && (
            <p className="text-caption text-muted">
              These are snapshots. Ask again after imports to refresh the figures.
            </p>
          )}
          {search && !matches.length && <p role="status">No answers match this search.</p>}
          {!view.history.length && (
            <p className="empty-message">
              Your first answer will appear here with its supporting records.
            </p>
          )}
          {matches.map(({ id, question, reply, pinned, createdAt }) => (
            <div key={id} className="thread-turn">
              <p className="text-caption text-muted">
                {pinned ? "Pinned · " : ""}Saved {formatInstantIST(createdAt)}
              </p>
              <Answer question={question} reply={reply} />
              <div className="mt-1 flex flex-wrap gap-1">
                {reply.suggested && (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setContext(id);
                      setQuestion(reply.suggested!);
                      composer.current?.focus();
                    }}
                  >
                    {reply.suggested}
                  </Button>
                )}
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => run({ op: "pin", id, pinned: !pinned })}
                >
                  {pinned ? "Unpin" : "Pin"}
                </Button>
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() => {
                    if (window.confirm("Delete this saved answer?")) void run({ op: "delete", id });
                  }}
                >
                  Delete answer
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
