import Link from "next/link";
import { cn } from "@/lib/cn";
import { SCREEN_STATES, SCREEN_STATE_LABELS, type ScreenState } from "@/lib/screen-state";

export interface StateDemoSwitcherProps {
  /** Route path of the current screen, e.g. "/" or "/jarvis". */
  basePath: string;
  current: ScreenState;
  /** Extra query values to keep on every link (for example { data: "fresh" }). */
  preserve?: Record<string, string>;
}

function hrefFor(basePath: string, state: ScreenState, preserve: Record<string, string>): string {
  const params = new URLSearchParams(preserve);
  if (state !== "ready") params.set("state", state);
  const query = params.toString();
  return query ? `${basePath}?${query}` : basePath;
}

/** Real links (?state=...) that let the owner preview every screen state. */
export function StateDemoSwitcher({ basePath, current, preserve = {} }: StateDemoSwitcherProps) {
  return (
    <nav aria-label="Demo screen state" className="mb-2">
      <p className="mb-0.5 text-caption text-muted">Preview screen state (demonstration only)</p>
      <ul className="flex flex-wrap gap-1">
        {SCREEN_STATES.map((state) => (
          <li key={state}>
            <Link
              href={hrefFor(basePath, state, preserve)}
              aria-current={state === current ? "true" : undefined}
              className={cn(
                "inline-flex min-h-[44px] items-center rounded-md border px-1.5 py-0.5 text-caption font-medium",
                "border-line bg-surface text-fg hover:bg-sunken",
                "aria-[current=true]:border-primary aria-[current=true]:bg-sunken aria-[current=true]:font-semibold aria-[current=true]:underline aria-[current=true]:underline-offset-4",
              )}
            >
              {SCREEN_STATE_LABELS[state]}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
