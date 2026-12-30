import { StatusBadge } from "@/components/ui/status-badge";
import { getNavItem, type NavId } from "@/lib/navigation";
import { PageHeader } from "./page-header";

export interface NotBuiltPanelProps {
  /** Short sentence about what will appear here and when. */
  message: string;
}

/** Honest placeholder: states plainly that the screen is not built and shows no fake data. */
export function NotBuiltPanel({ message }: NotBuiltPanelProps) {
  return (
    <section
      aria-label="Build status"
      className="rounded-lg border border-dashed border-line bg-surface p-3"
    >
      <StatusBadge status="neutral" label="Not built yet" />
      <p className="mt-1 max-w-prose">{message}</p>
    </section>
  );
}

/** Placeholder for navigation sections that are planned for a later batch or phase. */
export function PlaceholderPage({ id }: { id: NavId }) {
  const item = getNavItem(id);
  return (
    <>
      <PageHeader title={item.label} description={item.summary} />
      <NotBuiltPanel
        message={`${item.label} is not built yet. It is planned for a later phase (see docs/11-ROADMAP-PHASES.md). No data is shown here.`}
      />
    </>
  );
}
