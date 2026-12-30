"use client";

import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";

/**
 * Route error boundary. It deliberately does not render or log the error message: error text can
 * contain sensitive details and Phase 1 has no telemetry.
 */
export default function RouteError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <section className="state-panel rounded-lg border border-line bg-surface p-3">
      <div role="alert">
        <StatusBadge status="danger" label="Error" />
        <h1 className="mt-1 text-title font-semibold">This screen could not be loaded</h1>
        <p className="mt-0.5 max-w-prose text-muted">
          Something went wrong. No data was changed. You can try again.
        </p>
      </div>
      <Button className="mt-2" onClick={() => reset()}>
        Try again
      </Button>
    </section>
  );
}
