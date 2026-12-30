import { DemoDataSwitcher } from "@/components/overview/demo-data-switcher";
import type { ReactNode } from "react";
import { ScreenStatePanel, StateDemoSwitcher } from "@/components/states";
import { getNavItem, type NavId } from "@/lib/navigation";
import { parseScreenState } from "@/lib/screen-state";
import { NotBuiltPanel } from "./placeholder-page";
import { PageHeader } from "./page-header";

export interface ScreenDemoProps {
  id: NavId;
  /** Raw ?state= value from the route. */
  stateParam: string | string[] | undefined;
  /** What the ready state will contain and which batch builds it. */
  readyMessage: string;
  /** Real content for the ready state; when omitted, an honest "not built yet" panel is shown. */
  readyContent?: ReactNode;
  /** Query values kept when switching state (for example the demo dataset). */
  preserve?: Record<string, string>;
}

/**
 * Overview and Assistant in Batch B: the shell, header and every screen state are real; the ready
 * content is an honest placeholder until Batches C and D.
 */
export function ScreenDemo({
  id,
  stateParam,
  readyMessage,
  readyContent,
  preserve,
}: ScreenDemoProps) {
  const item = getNavItem(id);
  const state = parseScreenState(stateParam);
  return (
    <>
      <PageHeader
        title={item.label}
        description={
          id === "overview"
            ? "Wednesday, 2 December 2026 · IST"
            : "Your financial assistant · Synthetic workspace"
        }
      >
        {state === "ready" && (
          <DemoDataSwitcher
            current={preserve?.data === "fresh" ? "fresh" : "issues"}
            basePath={item.href}
          />
        )}
        <details className="screen-controls">
          <summary>Screen states</summary>
          <StateDemoSwitcher
            basePath={item.href}
            current={state}
            {...(preserve ? { preserve } : {})}
          />
        </details>
      </PageHeader>
      {state === "ready" ? (
        (readyContent ?? <NotBuiltPanel message={readyMessage} />)
      ) : (
        <ScreenStatePanel state={state} screen={item.label} retryHref={item.href} />
      )}
    </>
  );
}
