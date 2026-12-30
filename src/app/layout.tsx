import { productName } from "@/lib/product";
import type { Metadata, Viewport } from "next";
import { AppShell } from "@/components/shell/app-shell";
import { SkipLink } from "@/components/ui/skip-link";
import "./globals.css";
import { fixtureUI } from "@/server/fixture-ui";
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: { default: productName, template: "%s | " + productName },
  description: "Private, local-first personal finance workspace.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  colorScheme: "light dark",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en-IN" data-theme="dark" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{if(localStorage.getItem('jarvis-theme')==='light')document.documentElement.dataset.theme='light';if(localStorage.getItem('jarvis-rail')==='compact')document.documentElement.dataset.rail='compact'}catch{}",
          }}
        />
      </head>
      <body className="antialiased">
        <SkipLink />
        <aside role="note" className="text-caption text-center py-1 px-2 border-b border-line">
          Beta · No professional security audit · Not financial advice
        </aside>
        <AppShell fixtures={fixtureUI()}>{children}</AppShell>
      </body>
    </html>
  );
}
