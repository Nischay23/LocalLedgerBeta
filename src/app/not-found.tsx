import { ButtonLink } from "@/components/ui/button-link";
import { StatusBadge } from "@/components/ui/status-badge";

export default function NotFound() {
  return (
    <section className="state-panel rounded-lg border border-line bg-surface p-3">
      <StatusBadge status="neutral" label="Not found" />
      <h1 className="mt-1 text-title font-semibold">Page not found</h1>
      <p className="mt-0.5 max-w-prose text-muted">That page does not exist in this app.</p>
      <ButtonLink href="/" className="mt-2">
        Go to Overview
      </ButtonLink>
    </section>
  );
}
