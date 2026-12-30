import WorkspacePage from "@/app/workspace/client";
import { fixtureUI } from "@/server/fixture-ui";
import { FolderLock, FileInput } from "lucide-react";
import type { Metadata } from "next";
import { PageHeader } from "@/components/shell/page-header";
import { ButtonLink } from "@/components/ui/button-link";

export const metadata: Metadata = { title: "Documents" };
export default function DocumentsPage() {
  if (!fixtureUI()) return <WorkspacePage />;
  return (
    <>
      <PageHeader
        title="Documents"
        description="Your encrypted documents are in your personal workspace."
      />
      <div className="detail-grid">
        <section className="space-y-2 rounded-lg border border-line bg-surface p-3">
          <FolderLock className="tile-icon" size={32} aria-hidden />
          <h2 className="text-lead font-semibold">Private document vault</h2>
          <p>
            Sign in to upload, download or delete synthetic text fixtures. Real statements and
            identity documents remain disabled.
          </p>
          <ButtonLink href="/workspace#vault">Open private vault</ButtonLink>
        </section>
        <section className="glass-panel space-y-2 rounded-lg p-3">
          <FileInput className="tile-icon" size={32} aria-hidden />
          <h2 className="text-lead">Statement imports</h2>
          <p>
            Preview a synthetic CSV, XLSX or PDF and check the totals before saving it to your
            workspace.
          </p>
          <ButtonLink variant="secondary" href="/workspace#imports">
            Review imports
          </ButtonLink>
        </section>
      </div>
    </>
  );
}
