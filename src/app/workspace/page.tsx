import { fixtureUI } from "@/server/fixture-ui";
import WorkspacePage from "./client";
export default function Workspace() {
  return <WorkspacePage fixtures={fixtureUI()} />;
}
