import WorkspacePage from "@/app/workspace/client";
import { fixtureUI } from "@/server/fixture-ui";
import type { Metadata } from "next";
import { FinanceSection } from "@/components/finance-section";
export const metadata: Metadata = { title: "Protection" };
export default function Page() {
  if (!fixtureUI()) return <WorkspacePage />;
  return <FinanceSection id="protection" />;
}
