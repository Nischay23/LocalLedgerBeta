import {
  Blocks,
  Landmark,
  FileInput,
  ArrowLeftRight,
  ChartNoAxesCombined,
  ChartPie,
  ShieldCheck,
  Files,
  Target,
  AudioLines,
  Settings2,
} from "lucide-react";
import type { NavId } from "@/lib/navigation";
const icons = {
  overview: Blocks,
  accounts: Landmark,
  imports: FileInput,
  transactions: ArrowLeftRight,
  plan: ChartNoAxesCombined,
  portfolio: ChartPie,
  protection: ShieldCheck,
  documents: Files,
  goals: Target,
  jarvis: AudioLines,
  settings: Settings2,
};
export function NavIcon({ id }: { id: NavId }) {
  const Icon = icons[id];
  return <Icon aria-hidden="true" size={20} strokeWidth={1.75} />;
}
