import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export type Status = "success" | "warning" | "danger" | "info" | "neutral";

const styles: Record<Status, string> = {
  success: "bg-success-bg text-success-fg",
  warning: "bg-warning-bg text-warning-fg",
  danger: "bg-danger-bg text-danger-fg",
  info: "bg-info-bg text-info-fg",
  neutral: "bg-neutral-bg text-neutral-fg",
};

/** Each status has its own icon shape so meaning never depends on colour alone. */
const icons: Record<Status, ReactNode> = {
  success: <path d="M3 8.5l3.2 3.2L13 5" />,
  warning: <path d="M8 2.5l6 10.5H2L8 2.5zM8 7v3M8 11.5v.01" />,
  danger: <path d="M4 4l8 8M12 4l-8 8" />,
  info: <path d="M8 7v5M8 4.5v.01" />,
  neutral: <path d="M4 8h8" />,
};

export interface StatusBadgeProps {
  status: Status;
  /** Visible text label (required): colour and icon are supplementary. */
  label: string;
  className?: string;
}

export function StatusBadge({ status, label, className }: StatusBadgeProps) {
  return (
    <span
      className={cn(
        "badge inline-flex items-center gap-0.5 rounded-sm px-1 py-0.5 text-caption font-medium",
        styles[status],
        className,
      )}
    >
      <svg
        aria-hidden="true"
        focusable="false"
        viewBox="0 0 16 16"
        width="16"
        height="16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {icons[status]}
      </svg>
      <span>{label}</span>
    </span>
  );
}
