"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/cn";
import { NAV_ITEMS, isActive } from "@/lib/navigation";
import { Button } from "@/components/ui/button";
import { NavIcon } from "./nav-icons";
import { PanelLeft } from "lucide-react";
import { useSyncExternalStore } from "react";

function subscribe(update: () => void) {
  window.addEventListener("railchange", update);
  return () => window.removeEventListener("railchange", update);
}
export function RailToggle() {
  const collapsed = useSyncExternalStore(
    subscribe,
    () => document.documentElement.dataset.rail === "compact",
    () => false,
  );
  const label = collapsed ? "Expand sidebar" : "Collapse sidebar";
  return (
    <button
      type="button"
      className="rail-toggle"
      aria-label={label}
      title={label}
      aria-expanded={!collapsed}
      onClick={() => {
        const mode = collapsed ? "full" : "compact";
        document.documentElement.dataset.rail = mode;
        try {
          localStorage.setItem("jarvis-rail", mode);
        } catch {}
        window.dispatchEvent(new Event("railchange"));
      }}
    >
      <PanelLeft size={20} aria-hidden />
    </button>
  );
}

/** Desktop sidebar list. The current page is exposed with aria-current, not colour alone. */
export function SidebarNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Primary">
      <ul className="space-y-0.5">
        {NAV_ITEMS.map((item) => (
          <li key={item.id}>
            <Link
              prefetch={false}
              href={item.href}
              title={item.label}
              aria-current={isActive(pathname, item.href) ? "page" : undefined}
              className={cn(
                "flex min-h-[44px] items-center gap-1.5 rounded-md border-l-4 border-transparent px-1.5 py-1 text-fg",
                "hover:bg-sunken",
                "aria-[current=page]:border-primary aria-[current=page]:bg-sunken aria-[current=page]:font-semibold",
              )}
            >
              <NavIcon id={item.id} />
              <span>{item.label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

const barItem =
  "flex min-h-[56px] flex-col items-center justify-center gap-0.5 rounded-md px-0.5 py-0.5 text-caption text-fg hover:bg-sunken";

/** Mobile bottom bar: three primary sections plus "More", which opens the full list. */
export function BottomNav() {
  const pathname = usePathname();
  const dialogRef = useRef<HTMLDialogElement>(null);

  // Close the drawer whenever navigation completes.
  useEffect(() => {
    dialogRef.current?.close();
  }, [pathname]);

  const primary = NAV_ITEMS.filter((item) => item.mobilePrimary);
  const moreActive = NAV_ITEMS.some((item) => !item.mobilePrimary && isActive(pathname, item.href));

  return (
    <>
      <nav
        aria-label="Primary (mobile)"
        className="mobile-dock fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        <ul className="grid grid-cols-4">
          {primary.map((item) => (
            <li key={item.id}>
              <Link
                prefetch={false}
                href={item.href}
                aria-current={isActive(pathname, item.href) ? "page" : undefined}
                className={cn(
                  barItem,
                  "aria-[current=page]:bg-sunken aria-[current=page]:font-semibold",
                )}
              >
                <NavIcon id={item.id} />
                <span>{item.label}</span>
              </Link>
            </li>
          ))}
          <li>
            <button
              type="button"
              aria-haspopup="dialog"
              data-current={moreActive ? "more" : undefined}
              onClick={() => dialogRef.current?.showModal()}
              className={cn(barItem, "w-full", moreActive && "bg-sunken font-semibold")}
            >
              <svg
                aria-hidden="true"
                focusable="false"
                viewBox="0 0 16 16"
                width="20"
                height="20"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              >
                <path d="M3 8h.01M8 8h.01M13 8h.01" />
              </svg>
              <span>
                <span className="sr-only">More{moreActive ? " (current)" : ""}</span>
                <span aria-hidden="true">More</span>
              </span>
            </button>
          </li>
        </ul>
      </nav>

      <dialog
        ref={dialogRef}
        aria-labelledby="more-sections-title"
        onClick={(event) => {
          if (event.target === dialogRef.current) dialogRef.current?.close();
        }}
        className="m-0 mt-auto max-h-[85dvh] w-full max-w-none overflow-y-auto rounded-t-lg border border-line bg-surface p-2 text-fg backdrop:bg-black/50"
      >
        <h2 id="more-sections-title" className="mb-1 text-title font-semibold">
          All sections
        </h2>
        <nav aria-label="All sections">
          <ul className="space-y-0.5">
            {NAV_ITEMS.map((item) => (
              <li key={item.id}>
                <Link
                  prefetch={false}
                  href={item.href}
                  aria-current={isActive(pathname, item.href) ? "page" : undefined}
                  onClick={() => dialogRef.current?.close()}
                  className="flex min-h-[44px] items-center gap-1.5 rounded-md px-1.5 py-1 hover:bg-sunken aria-[current=page]:bg-sunken aria-[current=page]:font-semibold"
                >
                  <NavIcon id={item.id} />
                  <span>{item.label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <Button
          variant="secondary"
          className="mt-2 w-full"
          onClick={() => dialogRef.current?.close()}
        >
          Close
        </Button>
      </dialog>
    </>
  );
}
