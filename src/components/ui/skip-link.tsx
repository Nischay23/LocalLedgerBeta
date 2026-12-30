/** First focusable element on every page; lets keyboard users jump past navigation. */
export function SkipLink({ targetId = "main-content" }: { targetId?: string }) {
  return (
    <a
      href={`#${targetId}`}
      className="sr-only rounded-md bg-primary px-2 py-1 font-medium text-primary-fg focus:not-sr-only focus:fixed focus:top-1 focus:left-1 focus:z-50"
    >
      Skip to main content
    </a>
  );
}
