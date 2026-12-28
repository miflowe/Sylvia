import type { Metadata, Viewport } from "next";
import { Dancing_Script, Figtree } from "next/font/google";
import { TabBar } from "@/components/TabBar";
import { ServiceWorker } from "@/components/ServiceWorker";
import { THEME_SCRIPT } from "@/lib/theme";
import { WelcomeIntro } from "@/components/WelcomeIntro";
import { DesktopSiteHint } from "@/components/DesktopSiteHint";
import { WELCOME_SCRIPT } from "@/lib/welcome";
import "./globals.css";
import "./hill.css";

const sans = Figtree({ subsets: ["latin"], variable: "--font-sans", fallback: ["system-ui", "Segoe UI", "sans-serif"] });

// The handwriting from the opening, used only for short greetings.
const hand = Dancing_Script({ subsets: ["latin"], weight: "600", variable: "--font-hand", fallback: ["cursive"] });

export const metadata: Metadata = {
  title: "Sylvia",
  description: "Know your wildfire risk, get early warnings, and make your yard burn slower.",
  applicationName: "Sylvia",
  appleWebApp: { capable: true, title: "Sylvia", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f4ee" },
    { media: "(prefers-color-scheme: dark)", color: "#121a15" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // suppressHydrationWarning: THEME_SCRIPT sets data-theme on <html> before React hydrates.
    <html lang="en-CA" className={`${sans.variable} ${hand.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT + WELCOME_SCRIPT }} />
      </head>
      <body>
        {children}
        <TabBar />
        <ServiceWorker />
        <WelcomeIntro />
        <DesktopSiteHint />
      </body>
    </html>
  );
}
