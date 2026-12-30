import WorkspacePage from "@/app/workspace/client";
import { fixtureUI } from "@/server/fixture-ui";
import { Palette, LockKeyhole, ShieldCheck } from "lucide-react";
import { ThemeToggle } from "@/components/shell/theme-toggle";
import type { Metadata } from "next";
import { PageHeader } from "@/components/shell/page-header";
import { ButtonLink } from "@/components/ui/button-link";

export const metadata: Metadata = { title: "Connections & Settings" };
export default function SettingsPage() {
  if (!fixtureUI()) return <WorkspacePage />;
  return (
    <>
      <PageHeader
        title="Connections & Settings"
        description="Manage appearance and access your private demo workspace."
      />
      <div className="detail-grid">
        <section className="space-y-2 rounded-lg border border-line bg-surface p-3">
          <LockKeyhole className="tile-icon" size={28} aria-hidden />
          <h2 className="text-lead font-semibold">Personal workspace</h2>
          <p>
            Sign in to view your private synthetic snapshot and saved Assistant answers on this
            device.
          </p>
          <ButtonLink href="/workspace">Open workspace</ButtonLink>
        </section>
        <section className="glass-panel space-y-2 rounded-lg p-3">
          <Palette className="tile-icon" size={28} aria-hidden />
          <h2 className="text-lead">Appearance</h2>
          <p>
            Switch between dark and light. Your choice stays in this browser when storage is
            available.
          </p>
          <ThemeToggle />
        </section>
        <section className="glass-panel wide space-y-1 rounded-lg p-3">
          <ShieldCheck className="tile-icon" size={28} aria-hidden />
          <h2 className="text-lead">Privacy and connections</h2>
          <p>
            Bank connections are disabled. Private calculations run locally. Optional cloud
            follow-up suggestions require consent for each question.
          </p>
        </section>
      </div>
    </>
  );
}
