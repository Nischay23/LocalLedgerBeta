import { useState } from "react";
import Link from "next/link";
import { ThemeToggle } from "@/components/shell/theme-toggle";
import { Button } from "@/components/ui/button";
import type { View } from "./client";

function ModelPreference({ providers }: { providers: { local: boolean; ollama: boolean } }) {
  const [choice, setChoice] = useState<string>(() => {
    try {
      const saved = localStorage.getItem("jarvis-analysis");
      if ((saved === "local" || saved === "ollama") && providers[saved]) return saved;
      if (!saved && providers.local) return "local";
    } catch {
      /* storage blocked */
    }
    return "offline";
  });
  const [warning, setWarning] = useState(false);
  if (!providers.local && !providers.ollama) return <p>Offline · no local model configured.</p>;
  return (
    <label>
      Default analysis on this device
      <select
        value={choice}
        onChange={(e) => {
          try {
            localStorage.setItem("jarvis-analysis", e.target.value);
            setChoice(e.target.value);
            setWarning(false);
          } catch {
            setWarning(true);
          }
        }}
      >
        <option value="offline">Offline</option>
        {providers.local && <option value="local">Local model</option>}
        {providers.ollama && <option value="ollama">Ollama · local</option>}
      </select>
      {warning && <span role="alert">This browser blocked saving the preference.</span>}
    </label>
  );
}

export function SettingsPanel({
  view,
  busy,
  run,
}: {
  view: View;
  busy: boolean;
  run: (cmd: { op: string; [key: string]: unknown }) => Promise<unknown>;
}) {
  return (
    <>
      {view.privateHome && !view.plan.ownerSince && (
        <section id="owner" className="entry-form space-y-1">
          <h2>Personal workspace</h2>
          {view.plan.revision ||
          view.entries ||
          view.imports.length ||
          view.history.length ||
          view.documents.length ? (
            <p>
              Keep this test workspace intact. Personal setup requires a separate, empty private
              installation.
            </p>
          ) : (
            <form
              className="space-y-1"
              onSubmit={(e) => {
                e.preventDefault();
                void run({
                  op: "planning",
                  revision: 0,
                  change: { type: "startOwner", verified: true },
                });
              }}
            >
              <p>
                Use this empty workspace for your own balances and reviewed exports. Device sign-in
                and encryption stay on. This installation has no independent security or recovery
                approval.
              </p>
              <label>
                <input type="checkbox" required /> I control this device and understand local
                recovery. I understand that losing this PC could also lose my records and both
                backup copies.
              </label>
              <Button type="submit" disabled={busy}>
                Start personal records
              </Button>
            </form>
          )}
        </section>
      )}
      <section className="entry-form space-y-2">
        <h2>Accounts</h2>
        <Link className="text-primary underline" href="/accounts">
          Review banks, cards, loans and cash
        </Link>
      </section>
      <section
        className="entry-form space-y-2"
        aria-label="Privacy and maintenance"
        id="maintenance"
      >
        <h2>Security and data</h2>
        <details>
          <summary>Security</summary>
          <p>
            Sign out from the account menu on a shared device. Keep your Windows account locked when
            away. Never share your sign-in or recovery codes.
          </p>
        </details>
        <details>
          <summary>Backup and recovery</summary>
          <p>
            In PowerShell 7, replace PROFILE with the installation name. Back up first and drill the
            restore in an isolated database.
          </p>
          <code>pwsh -NoProfile -File scripts/home.ps1 -Instance PROFILE -Action Backup</code>
          <code>pwsh -NoProfile -File scripts/home.ps1 -Instance PROFILE -Action Drill</code>
          <p>A copy on the same PC cannot protect against losing the PC.</p>
        </details>
        <details>
          <summary>Export encrypted data</summary>
          <p>
            Local administrator only. Verify the workspace and prepare a separate export key and an
            unused destination before running <code>pnpm privacy export</code>. Keep the key apart
            from the archive.
          </p>
        </details>
        <details>
          <summary>Delete all data</summary>
          <p>
            Permanent erasure requires a separate local administrator confirmation of the exact
            workspace. Check your export and backup retention first. Only the administrator tool{" "}
            <code>pnpm privacy erase</code> can run this operation. This page cannot erase your
            records.
          </p>
        </details>
      </section>
      <section className="entry-form space-y-1">
        <h2>Assistant model</h2>
        <p>Calculations run on this device. Cloud AI is disabled.</p>
        <ModelPreference providers={view.providers} />
      </section>
      <section className="flex items-center justify-between">
        <h2>Appearance</h2>
        <ThemeToggle />
      </section>
      <section className="entry-form">
        <h2>Connections</h2>
        <p>Update from your exports. Live connections are disabled.</p>
        <nav aria-label="Update financial records" className="grid gap-1">
          <Link href="/portfolio" className="text-primary underline">
            Broker holdings · {view.plan.brokers.length}{" "}
            {view.plan.brokers.length === 1 ? "account" : "accounts"}
          </Link>
          <Link href="/imports" className="text-primary underline">
            Bank and card statements · {view.imports.length} confirmed
          </Link>
          <Link href="/transactions" className="text-primary underline">
            Review transaction alerts
          </Link>
        </nav>
        {view.connectors.items.map(
          ({ provider, state }) =>
            state && (
              <Button
                key={provider}
                disabled={busy}
                onClick={() =>
                  run({
                    op: "connector",
                    provider,
                    revision: view.connectors.revision,
                    action: { kind: "revoke" },
                  })
                }
              >
                Disconnect {provider}
              </Button>
            ),
        )}
      </section>
    </>
  );
}
