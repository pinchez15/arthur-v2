import type { Metadata, Viewport } from "next";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "./globals.css";
import { Providers } from "@/components/providers";

export const metadata: Metadata = {
  title: { default: "Truefield", template: "%s · Truefield" },
  description: "Turn raw data into clear, explainable charts for your own slides and assignments.",
  applicationName: "Truefield",
  icons: { icon: "/icon.svg" },
};

export const viewport: Viewport = {
  themeColor: "#fafafa",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-dvh bg-canvas-soft text-ink">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
