import { Contours } from "@/components/ui/art";
import type { ReactNode } from "react";
import { ButtonLink } from "@/components/ui/button-link";
import { StatusBadge, type Status } from "@/components/ui/status-badge";
import type { ProblemState } from "@/lib/screen-state";

interface Preset {
  status: Status;
  badge: string;
  title: (screen: string) => string;
  body: string;
}

const presets: Record<Exclude<ProblemState, "loading">, Preset> = {
  empty: {
    status: "neutral",
    badge: "Empty",
    title: (screen) => `No ${screen} data yet`,
    body: "Nothing has been added here yet. When data is imported it will appear on this screen. This is a demonstration of the empty state.",
  },
  error: {
    status: "danger",
    badge: "Error",
    title: (screen) => `${screen} could not be loaded`,
    body: "Something went wrong while preparing this screen. No data was changed. This is a demonstration of the error state.",
  },
  stale: {
    status: "warning",
    badge: "Stale data",
    title: () => "Some data is out of date",
    body: "At least one source is older than its freshness limit, so totals would be labelled incomplete instead of looking precise. This is a demonstration of the stale-data state.",
  },
  disconnected: {
    status: "neutral",
    badge: "Disconnected",
    title: () => "A source is disconnected",
    body: "This screen shows nothing from a disconnected source, and it will not pretend its data is current. This is a demonstration of the disconnected state.",
  },
  denied: {
    status: "danger",
    badge: "Permission denied",
    title: (screen) => `You do not have access to ${screen}`,
    body: "Access to this screen is restricted. Nothing was shown and nothing was changed. This is a demonstration of the permission-denied state.",
  },
};

function Frame({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <section
      aria-label={label}
      className="state-panel rounded-lg border border-line bg-surface p-3"
    >
      <Contours />
      {children}
    </section>
  );
}

function SkeletonBar({ className }: { className: string }) {
  return <div aria-hidden="true" className={`animate-pulse rounded-sm bg-sunken ${className}`} />;
}

export interface ScreenStatePanelProps {
  state: ProblemState;
  /** Human name of the screen, e.g. "Overview". */
  screen: string;
  /** Where "Try again" / "Back" links point (real navigation, not a fake button). */
  retryHref: string;
}

/** A single, consistent presentation for every non-ready screen state. */
export function ScreenStatePanel({ state, screen, retryHref }: ScreenStatePanelProps) {
  if (state === "loading") {
    return (
      <Frame>
        <div role="status" aria-busy="true">
          <StatusBadge status="info" label="Loading" />
          <h2 className="mt-1 text-title font-semibold">Loading {screen}</h2>
          <p className="mt-0.5 text-muted">
            {screen === "this screen"
              ? "Preparing your view…"
              : "Preparing synthetic records for this demonstration."}
          </p>
          <div className="mt-2 space-y-1">
            <SkeletonBar className="h-2 w-3/4" />
            <SkeletonBar className="h-2 w-full" />
            <SkeletonBar className="h-2 w-5/6" />
          </div>
        </div>
      </Frame>
    );
  }

  const preset = presets[state];
  const isError = state === "error";
  return (
    <Frame>
      <div role={isError ? "alert" : undefined}>
        <StatusBadge status={preset.status} label={preset.badge} />
        <h2 className="mt-1 text-title font-semibold">{preset.title(screen)}</h2>
        <p className="mt-0.5 max-w-prose text-muted">{preset.body}</p>
      </div>
      <div className="mt-2 flex flex-wrap gap-1">
        {state === "error" && <ButtonLink href={retryHref}>Try again</ButtonLink>}
        {(state === "stale" || state === "disconnected") && (
          <ButtonLink href="/settings" variant="secondary">
            Open Connections &amp; Settings
          </ButtonLink>
        )}
        {state === "denied" && (
          <ButtonLink href="/" variant="secondary">
            Back to Overview
          </ButtonLink>
        )}
        {(state === "empty" ||
          state === "stale" ||
          state === "disconnected" ||
          state === "denied") && (
          <ButtonLink href={retryHref} variant="ghost">
            Show the ready state
          </ButtonLink>
        )}
      </div>
    </Frame>
  );
}
