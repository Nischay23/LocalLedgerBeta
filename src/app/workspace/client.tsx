"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAV_ITEMS } from "@/lib/navigation";

import type { ConnectorView } from "@/server/connectors";
import { Contours } from "@/components/ui/art";
import type { Plan } from "@/modules/planning/plan";
import type { Portfolio } from "@/modules/portfolio/engine";
import {
  LockKeyhole,
  CircleUserRound,
  FlaskConical,
  Archive,
  ChartColumn,
  AudioLines,
  FileInput,
  Plus,
  ArrowUpRight,
  Landmark,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import type { FinanceView } from "./finance-panel";
import { Money, formatMoney, type MoneyJSON } from "@/lib/money";
import { formatDate, formatInstantIST, istDate, monthLabel } from "@/lib/dates";

import type { ImportHistory } from "@/server/imports";
import { LoadingPreview } from "./loading-preview";
// Keep the first authenticated view independent of the trade, NAV,
// journal and planning editors. The route selects which tools to fetch.
const Wealth = dynamic(() => import("./wealth").then((m) => m.Wealth), {
  loading: () => <LoadingPreview path="list" />,
});
const Checklist = dynamic(() => import("./checklist").then((m) => m.Checklist));
const HomeJarvis = dynamic(() => import("./finance-panel").then((m) => m.HomeJarvis), {
  loading: () => <div className="core-placeholder" aria-hidden />,
});
const JournalPanel = dynamic(() => import("./journal-panel").then((m) => m.JournalPanel), {
  loading: () => <LoadingPreview path="/transactions" />,
});
const Register = dynamic(() => import("./register").then((m) => m.Register), {
  loading: () => <LoadingPreview path="list" />,
});
const SettingsPanel = dynamic(() => import("./settings-panel").then((m) => m.SettingsPanel), {
  loading: () => <LoadingPreview path="/settings" />,
});
const CashSettings = dynamic(() => import("./cash-settings").then((m) => m.CashSettings), {
  loading: () => <LoadingPreview path="editor" />,
});
const SavingsGoals = dynamic(() => import("./savings-goals").then((m) => m.SavingsGoals), {
  loading: () => <LoadingPreview path="/goals" />,
});
const PrivateLedger = dynamic(() => import("./finance-panel").then((m) => m.PrivateLedger), {
  loading: () => <LoadingPreview path="list" />,
});
const Assistant = dynamic(() => import("./finance-panel").then((m) => m.Assistant), {
  loading: () => <LoadingPreview path="/jarvis" />,
});
const ImportPanel = dynamic(() => import("./import-panel").then((m) => m.ImportPanel), {
  loading: () => <LoadingPreview path="/imports" />,
});
const BrokerReview = dynamic(() => import("./broker-review").then((m) => m.BrokerReview), {
  loading: () => <LoadingPreview path="list" />,
});
const PortfolioPanel = dynamic(
  () => import("@/components/portfolio").then((m) => m.PortfolioPanel),
  { loading: () => <LoadingPreview path="list" /> },
);
const Planner = dynamic(() => import("@/components/planning-panel").then((m) => m.Planner), {
  loading: () => <LoadingPreview path="/plan" />,
});
const Protection = dynamic(() => import("@/components/planning-panel").then((m) => m.Protection), {
  loading: () => <LoadingPreview path="editor" />,
});
const CashFlowChart = dynamic(
  () => import("@/components/overview/cash-flow-chart").then((m) => m.CashFlowChart),
  { loading: () => <LoadingPreview path="chart" /> },
);
const ConnectorPanel = dynamic(() => import("./connector-panel").then((m) => m.ConnectorPanel), {
  loading: () => <LoadingPreview path="list" />,
});
export interface View extends FinanceView {
  briefing?: import("@/modules/jarvis/briefing").BriefItem[];
  privateHome: boolean;
  personal: boolean;
  connectors: ConnectorView;
  plan: Plan;
  portfolio: Portfolio;
  imports: ImportHistory;
  expiresAt: number;
  accounts: number;
  entries: number;
  cashFlow: {
    month: string;
    net: MoneyJSON;
    income: MoneyJSON;
    expenses: MoneyJSON;
    unmatched: number;
    duplicates: number;
  }[];
  netWorth: string;
  netStatus: string;
  assets: string;
  liabilities: string;
  available: string;
  availableStatus: string;
  asOf: string;
  documents: { id: string; createdAt: string }[];
}

type Progress = {
  failed: () => void;
  generation: (active: boolean) => void;
  update: (text: string) => void;
  signal: AbortSignal;
};
async function send(body: { op: string; screen?: string }, progress?: Progress) {
  const response = await fetch("/api/private", {
    method: "POST",
    ...(progress ? { signal: progress.signal } : {}),
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      ...(progress ? { Accept: "application/x-ndjson", "X-Assistant-Stream": "2" } : {}),
      ...(["preview", "confirm"].includes(body.op) ||
      (body.op === "planning" &&
        "change" in body &&
        (body.change as { type?: string })?.type === "broker")
        ? { "x-jarvis-import": "1" }
        : {}),
    },
    body: JSON.stringify(body),
  });
  if (response.status === 422) return response.json();
  if (!response.ok) throw new Error(String(response.status));
  if (progress && response.body) {
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let pending = "";
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) throw Error("503");
        pending += value;
        const lines = pending.split("\n");
        pending = lines.pop()!;
        for (const line of lines) {
          const frame = JSON.parse(line);
          if (frame.type === "done") return frame.view;
          if (frame.type === "error") throw Error(String(frame.status));
          if (frame.type === "generation") progress.generation(frame.active === true);
          if (frame.type === "preview") progress.update(frame.text);
        }
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
  }
  return response.json();
}

const inputClass = "mt-0.5 block min-h-[44px] w-full rounded-md border border-muted bg-canvas px-1";
function LedgerActions({ empty }: { empty: boolean }) {
  return (
    <nav className="ledger-shortcuts" aria-label="Update your finances">
      {[
        {
          label: "Import holdings",
          detail: "BrokerCSV or broker CSV",
          href: "/portfolio?import=holdings",
          Icon: ChartColumn,
        },
        {
          label: "Import statement",
          detail: "Bank or card · PDF, CSV, XLSX",
          href: "/imports",
          Icon: Landmark,
        },
        {
          label: "Add transaction",
          detail: "Income, expense or refund",
          href: "/transactions?add=1",
          Icon: Plus,
        },
      ].map(({ label, detail, href, Icon }) => (
        <Link key={href} href={href} aria-label={label}>
          <Icon aria-hidden size={19} />
          <span>
            {label}
            {empty && <small>{detail}</small>}
          </span>
          <ArrowUpRight aria-hidden size={16} />
        </Link>
      ))}
    </nav>
  );
}

export default function WorkspacePage({ fixtures = false }: { fixtures?: boolean }) {
  const pathname = usePathname();
  const route = pathname === "/workspace" ? "/" : pathname;
  const show = (path: string) => fixtures || route === path;
  const screen = fixtures
    ? undefined
    : route === "/"
      ? "overview"
      : route === "/transactions"
        ? "transactions"
        : route === "/imports"
          ? "imports"
          : route === "/jarvis"
            ? "jarvis"
            : "other";
  const title = NAV_ITEMS.find((x) => x.href === route)?.label ?? "Overview";
  const [view, setView] = useState<View | null>(null);
  const [busy, setBusy] = useState(true);
  const [notice, setNotice] = useState("");
  const authChannel = useRef<BroadcastChannel | null>(null);
  const username = useRef<HTMLInputElement>(null);
  const password = useRef<HTMLInputElement>(null);
  // Only the Windows launcher sets this presentation hint. Reads still require a valid session.
  const desktop =
    typeof window !== "undefined" && "jarvisDesktop" in window && window.jarvisDesktop === true;

  // Revalidate after another tab switches users, after a tab is restored, or when a session expires.
  useEffect(() => {
    let mounted = true;
    let retry: number | undefined;
    const channel = new BroadcastChannel("jarvis-auth");
    function reset() {
      window.location.reload();
    }
    authChannel.current = channel;
    channel.onmessage = reset;
    function restored(e: PageTransitionEvent) {
      if (e.persisted) reset();
    }
    window.addEventListener("pageshow", restored);
    // Only repeat a failed page read. A save or a login may already have committed.
    async function readScreen(first: boolean) {
      if (!mounted) return;
      try {
        const data = await send({ op: "read", screen });
        if (mounted) setView(data);
      } catch (error) {
        if (!mounted) return;
        if (first && error instanceof Error && error.message === "503") {
          retry = window.setTimeout(() => void readScreen(false), 250);
          return;
        }
        if (!(error instanceof Error) || error.message !== "401")
          setNotice("Local backend unavailable. Check the server setup.");
      }
      if (mounted) setBusy(false);
    }
    void readScreen(true);
    return () => {
      mounted = false;
      window.clearTimeout(retry);
      channel.close();
      window.removeEventListener("pageshow", restored);
    };
  }, [screen]);
  useEffect(() => {
    if (!view) return;
    const expiry = window.setTimeout(
      () => window.location.reload(),
      Math.max(0, view.expiresAt - Date.now()),
    );
    return () => window.clearTimeout(expiry);
  }, [view]);

  // Capture the owner's decision before the first saved goal, message or import
  // permanently makes an empty private workspace ineligible for personal setup.
  const awaitingSetup =
    view?.privateHome &&
    !view.plan.ownerSince &&
    !view.plan.revision &&
    !view.entries &&
    !view.imports.length &&
    !view.history.length &&
    !view.documents.length;
  async function run(body: { op: string; [key: string]: unknown }, progress?: Progress) {
    if (
      awaitingSetup &&
      !["read", "logout", "preview", "policyPreview"].includes(body.op) &&
      !(body.op === "assistant" && !body.approval) &&
      !(
        body.op === "planning" &&
        (body.change as { type?: string } | undefined)?.type === "startOwner"
      ) &&
      !window.confirm(
        "Save test data here? This will permanently block personal setup in this workspace. Cancel to keep it empty, then choose Personal setup.",
      )
    ) {
      setNotice("Nothing saved. Choose Personal setup before entering your own records.");
      return;
    }
    setBusy(true);
    setNotice("");
    // Only a reversible display preference may be optimistic. Never predict financial results.
    const prior = body.op === "pin" ? view : null;
    if (prior)
      setView({
        ...prior,
        history: prior.history.map((h) =>
          h.id === body.id ? { ...h, pinned: body.pinned === true } : h,
        ),
      });
    try {
      const result = await send(body, progress);
      if (body.op === "phoneStart" || body.op === "phoneCheck" || body.op === "phoneCancel")
        return result;
      if (result.error || body.op === "preview" || body.op === "policyPreview") return result;
      if (body.op === "assistant" && !body.approval) return result.review;
      if (body.op === "planning" || body.op === "assistant") {
        setView(result);
        return true;
      }
      if (body.op === "statementStatus" && !body.approval) return result;
      if (body.op === "confirm" || body.op === "forgetOriginal" || body.op === "statementStatus") {
        setView(await send({ op: "read", screen } as const));
        return result;
      }
      if (body.op === "download" || body.op === "policyFile") {
        const url = URL.createObjectURL(
          new Blob([result.document], { type: "text/plain;charset=utf-8" }),
        );
        const link = document.createElement("a");
        link.href = url;
        link.download = body.op === "policyFile" ? "synthetic-policy.txt" : "synthetic-demo.txt";
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        return;
      }
      if (body.op === "login" || body.op === "logout") {
        authChannel.current?.postMessage("changed");
        setView(body.op === "login" ? await send({ op: "read", screen } as const) : null);
      } else setView(result);
    } catch (error) {
      if (prior) setView(prior);
      if (progress?.signal.aborted) {
        setNotice("Stopped viewing this answer. Refresh to check saved history.");
        return;
      }
      progress?.failed();
      const status = error instanceof Error ? error.message : "";
      if (status === "401") setView(null);
      setNotice(
        status === "409"
          ? "Another edit was saved first. Your change was not applied. Copy any unsaved details before reloading, then review the latest version."
          : body.op === "connector" && status === "404"
            ? "Connection changed or expired. Reload this workspace and try again."
            : body.op === "assistant"
              ? body.approval
                ? "Approval could not be verified. Reload and check Recent actions."
                : "No change prepared. Check duplicates, labels and dates."
              : body.op === "planning"
                ? "Not saved. Check the values or reload if another tab changed your records."
                : ["policyPreview", "policyFile"].includes(body.op) &&
                    (status === "400" || status === "404")
                  ? "Check the synthetic policy, refresh stale data or request a new preview."
                  : body.op === "portfolio" && (status === "400" || status === "404")
                    ? "Record not saved. Check dates, quantities, prices, available units and duplicates. Refresh if another tab edited this portfolio."
                    : status === "400" && body.op === "chat"
                      ? "Check the question and consent settings."
                      : status === "400" && body.op === "upload"
                        ? "Use a supported plain text fixture."
                        : status === "429"
                          ? "Too many attempts. Try again in five minutes."
                          : status === "401"
                            ? desktop
                              ? ""
                              : "Sign in with a valid local account."
                            : "Request failed. Check the local backend and try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {fixtures ? (
        <PageHeader
          title="Personal workspace"
          description="Private synthetic records and saved Assistant answers."
        />
      ) : (
        <div className="page-heading" data-page={route}>
          <h1>{view || busy ? title : "Your workspace"}</h1>
          {view && (
            <div className="page-tools">
              {route !== "/jarvis" && (
                <HomeJarvis sheetOnly overview={route === "/"} view={view} busy={busy} run={run} />
              )}
              <details
                className="account-menu"
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.currentTarget.open = false;
                    e.currentTarget.querySelector("summary")?.focus();
                  }
                }}
                onBlur={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null))
                    e.currentTarget.open = false;
                }}
              >
                <summary aria-label="Account menu">
                  <CircleUserRound size={20} aria-hidden />
                  <span>Account</span>
                </summary>
                <div>
                  <Button disabled={busy} variant="ghost" onClick={() => run({ op: "logout" })}>
                    {desktop ? (
                      <>
                        <LockKeyhole size={15} aria-hidden /> Close workspace
                      </>
                    ) : (
                      "Sign out"
                    )}
                  </Button>
                </div>
              </details>
            </div>
          )}
        </div>
      )}
      <p
        role="status"
        className={notice ? "mb-1" : "sr-only"}
        data-notice={notice ? "error" : "busy"}
      >
        {notice || (busy && view ? "Working…" : "")}
      </p>
      {!view && busy ? (
        <div className="workspace-loading">
          <LoadingPreview path={route} />
        </div>
      ) : !view && desktop ? (
        <section className="desktop-closed">
          <LockKeyhole size={24} aria-hidden />
          <h2>{notice ? "Workspace unavailable" : "Workspace closed"}</h2>
          <p>Open Local Ledger Beta from your Windows desktop to return.</p>
        </section>
      ) : !view ? (
        <form
          method="post"
          className="sign-in max-w-md space-y-2 rounded-lg border border-line bg-surface p-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!password.current || !username.current) return;
            void run({
              op: "login",
              username: username.current.value,
              password: password.current.value,
            });
            password.current.value = "";
          }}
        >
          <div className="access-art" aria-hidden="true">
            <Contours />
            <LockKeyhole size={26} className="tile-icon" />
          </div>
          <h2 className="text-title font-semibold">Private sign-in</h2>
          <p className="text-muted">Use your local account. Never enter bank credentials.</p>
          {!fixtures && (
            <details>
              <summary>First time here?</summary>
              <p>
                Set up an empty workspace in PowerShell from the project folder. Choose your app
                passphrase locally.
              </p>
              <code>./scripts/pilot.ps1 init -Pilot personal -Port 55519 -NetworkIndex 45</code>
              <p>
                Then start that profile with <code>./scripts/pilot.ps1 start -Pilot personal</code>.
                The default username is owner.
              </p>
            </details>
          )}
          <label className="block">
            Local username
            <input
              ref={username}
              className={inputClass}
              autoComplete="username"
              required
              maxLength={32}
            />
          </label>
          <label className="block">
            App password
            <input
              ref={password}
              className={inputClass}
              type="password"
              autoComplete="current-password"
              required
              minLength={15}
              maxLength={128}
            />
          </label>
          <Button type="submit" disabled={busy}>
            Sign in
          </Button>
        </form>
      ) : fixtures && view.personal ? (
        <Link href="/" className="text-primary underline">
          Return to your personal workspace
        </Link>
      ) : !fixtures && !view.personal ? (
        <p>This profile contains test records. Sign out and start a new personal pilot.</p>
      ) : (
        <div className={!fixtures && route === "/" ? "command-layout" : undefined}>
          <div
            className="workspace space-y-2"
            data-route={fixtures ? undefined : route}
            data-screen={fixtures ? "fixtures" : screen}
          >
            {!fixtures && (
              <p className="workspace-mode">
                {view.plan.ownerSince ? (
                  <>
                    <LockKeyhole size={14} aria-hidden />
                    Personal records · Offline Assistant
                  </>
                ) : (
                  <>
                    <FlaskConical size={14} aria-hidden />
                    Synthetic inputs only
                    {view.privateHome && (
                      <>
                        {" "}
                        ·{" "}
                        <Link className="text-primary underline" href="/settings#owner">
                          Personal setup
                        </Link>
                        {awaitingSetup && " · Set up before saving anything."}
                      </>
                    )}
                  </>
                )}
              </p>
            )}
            {fixtures && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <p>
                    {view.accounts} {view.accounts === 1 ? "account" : "accounts"} · {view.entries}{" "}
                    {view.entries === 1 ? "entry" : "entries"} · As of {formatInstantIST(view.asOf)}
                  </p>
                  <Button disabled={busy} variant="secondary" onClick={() => run({ op: "logout" })}>
                    Sign out
                  </Button>
                </div>
                <nav className="jump-links" aria-label="Workspace sections">
                  <a href="#activity">
                    <ChartColumn aria-hidden size={16} />
                    Activity
                  </a>
                  <a href="#imports">
                    <FileInput aria-hidden size={16} />
                    Imports
                  </a>
                  <a href="#vault">
                    <Archive aria-hidden size={16} />
                    Vault
                  </a>
                  <a href="#investments">
                    <ChartColumn aria-hidden size={16} /> Portfolio
                  </a>
                  <a href="#connections">Connections</a>
                  <a href="#planning">Plan</a>
                  <a href="#protection">Protection</a>
                  <a href="#ask">
                    <AudioLines aria-hidden size={16} />
                    Assistant
                  </a>
                </nav>
              </>
            )}
            {!fixtures && route === "/" && (
              <>
                {!view.entries && !view.positions.length && (
                  <section className="welcome">
                    <h2>Start your ledger</h2>
                    <p>
                      Preview an export or add your first entry. You review every import before
                      saving.
                    </p>
                    <LedgerActions empty />
                  </section>
                )}
                {view.plan.register.some((row) => row.overlap) && (
                  <p role="status">
                    Some manual accounts may overlap statements. Totals exclude them until you{" "}
                    <Link className="text-primary underline" href="/accounts">
                      review the matches
                    </Link>
                    .
                  </p>
                )}
                <section className="snapshot">
                  <div>
                    <h2>Net worth</h2>
                    <strong data-missing={view.netWorth === "Unknown"}>
                      <span className="balance-value" key={view.netWorth}>
                        {view.netWorth}
                      </span>
                    </strong>
                    <p>
                      {view.netWorth === "Unknown" ? (
                        "No dated balances"
                      ) : (
                        <>
                          <time dateTime={istDate(view.asOf)}>
                            As of {formatDate(istDate(view.asOf))}
                          </time>
                          {" · "}
                          {view.netStatus}
                        </>
                      )}
                    </p>
                  </div>
                  <div>
                    <h2>Available to spend</h2>
                    <strong data-missing={view.available === "Unknown"}>
                      <span className="balance-value" key={view.available}>
                        {view.available}
                      </span>
                    </strong>
                    <p>
                      {view.available === "Unknown"
                        ? "Review balances, commitments, reserve and payday."
                        : "Estimate before " +
                          (view.plan.cash.review?.payday
                            ? formatDate(view.plan.cash.review.payday)
                            : "next payday") +
                          " · Recorded commitments only"}
                    </p>
                    <Link className="review-cash inline-block py-1 text-primary" href="/accounts">
                      Review cash settings
                    </Link>
                  </div>
                </section>
                {(view.entries > 0 || view.positions.length > 0) && <LedgerActions empty={false} />}
                {!!view.briefing?.length && (
                  <details className="briefing" open>
                    <summary>
                      Today’s briefing <span>{formatDate(istDate(view.asOf))}</span>
                    </summary>
                    <ul>
                      {view.briefing.map((item, i) => (
                        <li key={i}>
                          <div>
                            <strong data-level={item.level}>{item.level}</strong> {item.title}
                            <p>{item.reason}</p>
                            <small>{item.source}</small>
                          </div>
                          <Link href={item.link}>{item.action} →</Link>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                <Wealth
                  positions={view.positions}
                  assets={view.assets}
                  liabilities={view.liabilities}
                />
                {view.entries > 0 && (
                  <div className="activity-grid">
                    <section className="flow-section">
                      <h2>Monthly cash flow</h2>
                      <CashFlowChart
                        rows={view.cashFlow}
                        initialMonth={view.ledger[0]?.day.slice(0, 7)}
                      />
                    </section>
                    <section className="recent">
                      <div className="flex flex-wrap items-center justify-between">
                        <h2>Recent activity</h2>
                        <Link href="/transactions" className="jv-button px-1 text-primary">
                          View ledger →
                        </Link>
                      </div>
                      <ul>
                        {view.ledger.slice(0, 5).map((row) => (
                          <li key={row.id}>
                            <div>
                              {row.description}
                              <small>
                                {formatDate(row.day)} · {row.category ?? row.kind}
                                {row.excluded ? " · Excluded" : ""}
                              </small>
                            </div>
                            <strong className="tabular-nums">
                              {formatMoney(Money.fromJSON(row.amount))}
                            </strong>
                          </li>
                        ))}
                      </ul>
                    </section>
                  </div>
                )}
                {view.plan.goals.length > 0 && (
                  <section className="overview-targets">
                    <div>
                      <h2>Goals</h2>
                      <Link href="/goals">
                        View goals <ArrowUpRight size={16} aria-hidden />
                      </Link>
                    </div>
                    {view.plan.goals.map((g) => (
                      <div key={g.id}>
                        <span>{g.name}</span>
                        <progress
                          aria-label={g.name + " progress"}
                          max={10000}
                          value={g.progress}
                        />
                        <b>
                          {g.allocated} <small>of {g.target}</small>
                        </b>
                      </div>
                    ))}
                  </section>
                )}
                <Checklist plan={view.plan} />
                {(view.accounts > 0 || view.entries > 0) && <PrivateLedger view={view} />}
              </>
            )}
            {!fixtures && route === "/transactions" && (
              <JournalPanel view={view} busy={busy} run={run} />
            )}
            {!fixtures && route === "/goals" && (
              <SavingsGoals plan={view.plan} busy={busy} run={run} />
            )}
            {!fixtures && route === "/accounts" && (
              <>
                {" "}
                <Register
                  kind="bank"
                  key={"bank" + view.plan.revision}
                  plan={view.plan}
                  busy={busy}
                  run={run}
                  asOf={view.asOf}
                />
                <Register
                  kind="card"
                  key={"card" + view.plan.revision}
                  plan={view.plan}
                  busy={busy}
                  run={run}
                  asOf={view.asOf}
                />
                <Register
                  kind="loan"
                  key={"loan" + view.plan.revision}
                  plan={view.plan}
                  busy={busy}
                  run={run}
                  asOf={view.asOf}
                />
                <CashSettings
                  key={view.plan.cash.accounts.map((a) => a.id).join(",")}
                  plan={view.plan}
                  asOf={view.asOf}
                  busy={busy}
                  run={run}
                />
              </>
            )}
            {!fixtures && route === "/settings" && (
              <SettingsPanel view={view} busy={busy} run={run} />
            )}
            {fixtures && (
              <>
                <div className="grid gap-2 sm:grid-cols-2">
                  {[
                    ["Net worth", view.netWorth, view.netStatus],
                    ["Available to spend", view.available, view.availableStatus],
                  ].map(([label, value, status]) => (
                    <div
                      key={label}
                      className="metric-card rounded-lg border border-line bg-surface p-3"
                    >
                      <Contours />
                      <h2 className="text-muted">
                        {label} · {status}
                      </h2>
                      <p className="mt-1 text-display font-semibold tabular-nums">
                        <span key={value} className="amount-roll">
                          {value}
                        </span>
                      </p>
                    </div>
                  ))}
                </div>
                <details id="activity" className="rounded-lg border border-line bg-surface p-2">
                  <summary className="cursor-pointer font-semibold">Monthly cash flow</summary>
                  <p className="my-1 text-caption text-muted">
                    Net income less expenses after refunds. Transfers and card settlements are
                    excluded. The current demo month is partial.
                  </p>
                  {view.cashFlow.map((m) => (
                    <div
                      key={m.month}
                      className="flex flex-wrap justify-between gap-1 border-t border-line py-1"
                    >
                      <span>
                        {monthLabel(m.month)}
                        <span className="block text-caption text-muted">
                          Income {formatMoney(Money.fromJSON(m.income))} · Expenses{" "}
                          {formatMoney(Money.fromJSON(m.expenses))}
                          {m.unmatched > 0 && " · Unmatched payments or transfers"}
                        </span>
                        {m.duplicates > 0 && " · Unresolved duplicates counted"}
                      </span>
                      <span className="tabular-nums">{formatMoney(Money.fromJSON(m.net))}</span>
                    </div>
                  ))}
                </details>
                <PrivateLedger view={view} />
              </>
            )}
            {show("/plan") && <Planner plan={view.plan} busy={busy} run={run} />}
            {!fixtures && route === "/protection" && (
              <Register
                kind="policy"
                key={"policy" + view.plan.revision}
                plan={view.plan}
                busy={busy}
                run={run}
                asOf={view.asOf}
              />
            )}
            {show("/protection") && (fixtures || view.plan.policies.length > 0) && (
              <Protection plan={view.plan} busy={busy} run={run} personal={!fixtures} />
            )}
            {!fixtures && route === "/portfolio" && (
              <>
                <Wealth positions={view.positions} portfolio />
                <BrokerReview plan={view.plan} asOf={view.asOf} busy={busy} run={run} />
                <Register
                  kind="holding"
                  key={"holding" + view.plan.revision}
                  plan={view.plan}
                  busy={busy}
                  run={run}
                  asOf={view.asOf}
                />
              </>
            )}
            {show("/portfolio") &&
              (fixtures ||
                view.portfolio.events.length > 0 ||
                view.portfolio.holdings.length > 0) && (
                <PortfolioPanel
                  report={view.portfolio}
                  busy={busy}
                  run={run}
                  personal={!fixtures}
                />
              )}
            {fixtures && (
              <ConnectorPanel
                portfolio={view.portfolio}
                data={view.connectors}
                busy={busy}
                run={run}
              />
            )}
            {show("/imports") && (
              <ImportPanel
                history={view.imports}
                busy={busy}
                run={run}
                fixtures={fixtures}
                owner={!!view.plan.ownerSince}
              />
            )}
            {show("/documents") && (
              <section
                id="vault"
                className="scroll-mt-8 space-y-1 rounded-lg border border-line bg-surface p-2"
              >
                <h2 className="text-lead font-semibold">
                  <Archive aria-hidden size={20} />
                  Encrypted documents
                </h2>
                {view.plan.ownerSince ? (
                  <p>
                    PDF and image uploads are locked pending security review. Your existing
                    documents remain available.
                  </p>
                ) : (
                  <>
                    <p className="text-caption text-muted" id="document-format">
                      Plain text · synthetic fixtures only · 8 KiB maximum. Downloads are
                      unencrypted on your device.
                    </p>
                    <label className="block">
                      Upload synthetic document
                      <input
                        type="file"
                        className="vault-file"
                        aria-describedby="document-format"
                        disabled={busy}
                        accept=".txt,text/plain"
                        onChange={async (event) => {
                          const file = event.currentTarget.files?.[0];
                          event.currentTarget.value = "";
                          if (!file) return;
                          if (file.size > 8192 || !file.name.toLowerCase().endsWith(".txt")) {
                            setNotice("Select a synthetic .txt fixture up to 8 KiB.");
                            return;
                          }
                          try {
                            await run({ op: "upload", document: await file.text() });
                          } catch {
                            setNotice("Could not read the synthetic file.");
                          }
                        }}
                      />
                    </label>
                  </>
                )}
                {!view.documents.length && (
                  <div className="vault-empty">
                    <Archive size={28} aria-hidden />
                    <p>Your vault is empty.</p>
                    <small>
                      {view.plan.ownerSince
                        ? "Stored documents will appear here."
                        : "Use the file picker above to add a test document."}
                    </small>
                  </div>
                )}
                {view.documents.map(({ id, createdAt }) => (
                  <div
                    key={id}
                    className="flex flex-wrap items-center gap-1 border-t border-line pt-1"
                  >
                    <span className="text-caption">
                      Text document · {formatInstantIST(createdAt)}
                    </span>
                    <Button
                      variant="secondary"
                      disabled={busy}
                      onClick={() => run({ op: "download", id })}
                    >
                      Download document
                    </Button>
                    <Button
                      variant="ghost"
                      disabled={busy}
                      onClick={() => {
                        if (window.confirm("Delete this document?"))
                          void run({ op: "removeDocument", id });
                      }}
                    >
                      Delete document
                    </Button>
                  </div>
                ))}
              </section>
            )}
            {show("/jarvis") && <Assistant view={view} busy={busy} run={run} compact={!fixtures} />}
          </div>
          {!fixtures && route === "/" && <HomeJarvis view={view} busy={busy} run={run} />}
        </div>
      )}
    </>
  );
}
