import Link from "next/link";
import { cn } from "@/lib/cn";
import type { DemoVariant } from "@/lib/demo";

const OPTIONS: ReadonlyArray<{ variant: DemoVariant; label: string; href: string }> = [
  { variant: "issues", label: "With data problems", href: "/" },
  { variant: "fresh", label: "All sources refreshed", href: "/?data=fresh" },
];

/** Real links that switch between the two synthetic datasets (shows the complete/incomplete flip). */
export function DemoDataSwitcher({
  current,
  basePath = "/",
}: {
  current: DemoVariant;
  basePath?: string;
}) {
  return (
    <nav aria-label="Demo dataset" className="dataset mb-2">
      <p className="mb-0.5 text-caption text-muted">Demo dataset</p>
      <ul className="flex flex-wrap gap-1">
        {OPTIONS.map((o) => (
          <li key={o.variant}>
            <Link
              href={basePath + o.href.slice(1)}
              aria-current={o.variant === current ? "true" : undefined}
              className={cn(
                "inline-flex min-h-[44px] items-center rounded-md border px-1.5 py-0.5 text-caption font-medium",
                "border-line bg-surface text-fg hover:bg-sunken",
                "aria-[current=true]:border-primary aria-[current=true]:bg-sunken aria-[current=true]:font-semibold aria-[current=true]:underline aria-[current=true]:underline-offset-4",
              )}
            >
              {o.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
