import WorkspacePage from "@/app/workspace/client";
import { fixtureUI } from "@/server/fixture-ui";
import { OverviewDashboard } from "@/components/overview/overview-dashboard";
import { ScreenDemo } from "@/components/shell/screen-demo";
import { parseDemoVariant } from "@/lib/demo";

export default async function OverviewPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!fixtureUI()) return <WorkspacePage />;
  const { state, data } = await searchParams;
  const variant = parseDemoVariant(data);
  return (
    <ScreenDemo
      id="overview"
      stateParam={state}
      readyMessage="The Overview dashboard is not available."
      readyContent={<OverviewDashboard showSwitcher={false} variant={variant} />}
      preserve={variant === "fresh" ? { data: "fresh" } : {}}
    />
  );
}
