import WorkspacePage from "@/app/workspace/client";
import { fixtureUI } from "@/server/fixture-ui";
import type { Metadata } from "next";
import { ScreenDemo } from "@/components/shell/screen-demo";
import { Chat } from "@/components/jarvis/chat";
import { parseDemoVariant } from "@/lib/demo";

export const metadata: Metadata = { title: "Assistant" };

export default async function JarvisPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!fixtureUI()) return <WorkspacePage />;
  const { state, data } = await searchParams;
  const variant = parseDemoVariant(data);
  return (
    <ScreenDemo
      id="jarvis"
      stateParam={state}
      readyMessage="Assistant is unavailable."
      preserve={variant === "fresh" ? { data: "fresh" } : {}}
      readyContent={
        <div className="chat-page">
          <Chat variant={variant} key={variant} />
        </div>
      }
    />
  );
}
