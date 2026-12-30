import { Contours } from "@/components/ui/art";
import {
  Wallet,
  ChartPie,
  ChartColumn,
  CalendarDays,
  Target,
  Activity,
  ShieldCheck,
  Bell,
} from "lucide-react";
import type { ReactNode } from "react";
import { formatInstantIST } from "@/lib/dates";
import { formatMoney, type Money } from "@/lib/money";
import { StatusBadge } from "@/components/ui/status-badge";
import type { FreshnessStatus } from "@/modules/finance/freshness";
import { FRESHNESS_BADGE } from "./text";

/** A monetary value formatted with Indian grouping and aligned digits. */
export function MoneyText({
  value,
  sign,
  className,
}: {
  value: Money;
  sign?: "auto" | "always";
  className?: string;
}) {
  return (
    <span className={`tabular-nums ${className ?? ""}`}>
      {formatMoney(value, { sign: sign ?? "auto" })}
    </span>
  );
}

export function FreshnessBadge({ status }: { status: FreshnessStatus }) {
  const badge = FRESHNESS_BADGE[status];
  return <StatusBadge status={badge.status} label={badge.label} />;
}

/** "Complete" / "Incomplete" label for any derived total (doc 09: never imply false precision). */
export function CompletenessBadge({ status }: { status: "complete" | "incomplete" }) {
  return status === "complete" ? (
    <StatusBadge status="success" label="Complete" />
  ) : (
    <StatusBadge status="warning" label="Incomplete" />
  );
}

export function AsOf({ instant, children }: { instant: string | null; children?: ReactNode }) {
  return (
    <span className="text-caption text-muted">
      {instant ? `As of ${formatInstantIST(instant)}` : "No observation"}
      {children ? <> &middot; {children}</> : null}
    </span>
  );
}

/** Shared card frame for dashboard panels. */
export function Panel({
  id,
  title,
  children,
  className,
}: {
  id: string;
  title: string;
  children: ReactNode;
  className?: string;
}) {
  const Icon =
    (
      {
        available: Wallet,
        networth: ChartPie,
        cashflow: ChartColumn,
        obligations: CalendarDays,
        goals: Target,
        alerts: Bell,
        quality: ShieldCheck,
      } as Record<string, typeof Wallet>
    )[id] ?? Activity;
  return (
    <section
      data-panel={id}
      aria-labelledby={`${id}-title`}
      className={`min-w-0 rounded-lg border border-line bg-surface p-3 ${className ?? ""}`}
    >
      {(id === "available" || id === "networth") && <Contours reverse={id === "networth"} />}
      <h2 id={`${id}-title`} className="mb-1 text-title font-semibold">
        <Icon size={19} aria-hidden />
        {title}
      </h2>
      {children}
    </section>
  );
}

/** Horizontally scrollable, keyboard-focusable region for wide tables. */
export function TableRegion({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      className="overflow-x-auto rounded-md border border-line"
    >
      {children}
    </div>
  );
}
