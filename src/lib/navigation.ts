/**
 * Primary navigation (docs/09-UX-UI-DESIGN-SYSTEM.md, "Information architecture").
 * Single source of truth for the sidebar, the mobile bar, page titles and placeholders.
 */
export type NavId =
  | "overview"
  | "transactions"
  | "accounts"
  | "imports"
  | "plan"
  | "portfolio"
  | "protection"
  | "documents"
  | "goals"
  | "jarvis"
  | "settings";

export interface NavItem {
  id: NavId;
  label: string;
  href: string;
  /** What this section will contain (from doc 09). Used by honest "not built yet" placeholders. */
  summary: string;
  /** Shown directly in the mobile bottom bar; everything else is under "More". */
  mobilePrimary: boolean;
}

export const NAV_ITEMS: readonly NavItem[] = [
  {
    id: "overview",
    label: "Overview",
    href: "/",
    summary:
      "Net worth with coverage and freshness, available-to-spend, upcoming obligations, goal progress, recent changes and top alerts.",
    mobilePrimary: true,
  },
  {
    id: "transactions",
    label: "Transactions",
    href: "/transactions",
    summary:
      "Search and filter, category confidence, the import and review queue, transfers and refunds.",
    mobilePrimary: true,
  },
  {
    id: "accounts",
    label: "Accounts",
    href: "/accounts",
    summary: "Review bank balances, cards, loans, reserves and payday.",
    mobilePrimary: false,
  },
  {
    id: "imports",
    label: "Statement imports",
    href: "/imports",
    summary: "Preview and reconcile statements before saving.",
    mobilePrimary: false,
  },
  {
    id: "plan",
    label: "Plan & Budget",
    href: "/plan",
    summary:
      "Monthly cash flow, fixed commitments, planned savings, the fun budget and a purchase decision helper.",
    mobilePrimary: false,
  },
  {
    id: "portfolio",
    label: "Portfolio",
    href: "/portfolio",
    summary:
      "SIPs, mutual funds, shares and STAFF_SHARES, allocations, cost and value over time, with data timestamps.",
    mobilePrimary: false,
  },
  {
    id: "protection",
    label: "Protection",
    href: "/protection",
    summary:
      "Term and health policies, group and family cover, renewals, exclusions and missing data.",
    mobilePrimary: false,
  },
  {
    id: "documents",
    label: "Documents",
    href: "/documents",
    summary:
      "A secure vault with tags, extraction review, expiry and reminder dates, and citations back to the page.",
    mobilePrimary: false,
  },
  {
    id: "goals",
    label: "Goals",
    href: "/goals",
    summary: "Emergency fund, purchases, family goals, home, travel and long-term assets.",
    mobilePrimary: false,
  },
  {
    id: "jarvis",
    label: "Assistant",
    href: "/jarvis",
    summary: "A conversational assistant with cited records, plans and feedback.",
    mobilePrimary: true,
  },
  {
    id: "settings",
    label: "Connections & Settings",
    href: "/settings",
    summary: "Integrations, consent, privacy, export and delete, notifications and preferences.",
    mobilePrimary: false,
  },
];

export function getNavItem(id: NavId): NavItem {
  const item = NAV_ITEMS.find((candidate) => candidate.id === id);
  if (!item) throw new Error(`Unknown navigation item: ${id}`);
  return item;
}

/** "/" is active only on the exact root; other items are active on their path and sub-paths. */
export function isActive(pathname: string | null, href: string): boolean {
  if (pathname === null) return false;
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}
