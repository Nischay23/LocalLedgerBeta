import { productName } from "@/lib/product";
import { ThemeToggle } from "./theme-toggle";
import dynamic from "next/dynamic";
import Link from "next/link";
import type { ReactNode } from "react";
import { LockKeyhole, PanelsTopLeft, ArrowUpRight } from "lucide-react";
import { BottomNav, SidebarNav } from "./nav-links";
import { SyntheticBanner } from "./synthetic-banner";
import { RailToggle } from "./nav-links";
import { FileInput } from "lucide-react";
const ShellMotion = dynamic(() => import("./motion").then((m) => m.ShellMotion));
function Brand() {
  return (
    <Link prefetch={false} href="/" className="brand" aria-label={productName + " home"}>
      <svg viewBox="0 0 40 40" width="36" height="36" aria-hidden="true">
        <path fill="currentColor" d="M7 4h29l-5 7H2zM22 14h8v12L19 37 3 21h10l6 6 3-3z" />
      </svg>
      <span>
        {productName.replace(/^Financial /, "").replace(/ OS$/, "")}{" "}
        {productName.endsWith(" OS") && <small>OS</small>}
      </span>
    </Link>
  );
}
export function AppShell({
  children,
  fixtures = false,
}: {
  children: ReactNode;
  fixtures?: boolean;
}) {
  return (
    <>
      <ShellMotion />
      <div className={fixtures ? "shell" : "shell product"}>
        <aside className="rail hidden lg:flex">
          <Brand />
          <p className="overline">Personal finance</p>
          <SidebarNav />
          <div className="rail-foot">
            {fixtures && (
              <Link prefetch={false} href="/preview">
                <PanelsTopLeft size={17} aria-hidden />
                Design preview
              </Link>
            )}
            <p>
              <span className="signal" />
              {fixtures ? "Synthetic environment" : "Local only"}
            </p>
          </div>
        </aside>
        <div className="min-w-0">
          <header className="toolbar">
            <div className="lg:hidden">
              <Brand />
            </div>
            {fixtures ? (
              <SyntheticBanner />
            ) : (
              <>
                <RailToggle />
                <span className="safety-note">Local workspace</span>
              </>
            )}
            <div className="toolbar-actions">
              <button
                type="button"
                className="command-trigger"
                aria-haspopup="dialog"
                aria-keyshortcuts="Control+k"
                title="Find a section or open Assistant"
              >
                <svg
                  width="18"
                  height="18"
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  fill="none"
                >
                  <circle cx="10" cy="10" r="7" />
                  <path d="m15 15 6 6" />
                </svg>
                <span>Quick access</span>
                <kbd>Ctrl K</kbd>
              </button>
              <ThemeToggle />
              {fixtures ? (
                <Link
                  prefetch={false}
                  className="workspace-link"
                  aria-label="Personal workspace"
                  href="/workspace"
                >
                  <LockKeyhole aria-hidden size={16} />
                  <span>Workspace</span>
                  <ArrowUpRight aria-hidden size={15} />
                </Link>
              ) : (
                <Link
                  prefetch={false}
                  className="workspace-link"
                  aria-label="Import statement"
                  href="/imports"
                >
                  <FileInput size={17} aria-hidden />
                  <span>Import</span>
                </Link>
              )}
            </div>
          </header>
          <main id="main-content" tabIndex={-1} className="main-view outline-none">
            {children}
          </main>
        </div>
      </div>
      <BottomNav />
    </>
  );
}
