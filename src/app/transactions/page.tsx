import WorkspacePage from "@/app/workspace/client";
import { fixtureUI } from "@/server/fixture-ui";
import type { Metadata } from "next";
import { Ledger } from "@/components/ledger";
import { PageHeader } from "@/components/shell/page-header";

export const metadata: Metadata = { title: "Transactions" };

export default function Page() {
  if (!fixtureUI()) return <WorkspacePage />;
  return (
    <>
      <PageHeader
        title="Transactions"
        description="Review spending across demo bank and card accounts."
      />
      <Ledger />
    </>
  );
}
