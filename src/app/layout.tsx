import type { Metadata, Viewport } from "next";
import { MotionConfig } from "motion/react";
import { PwaSetup } from "@/components/Pwa";
import "./globals.css";

// PWA (v1.4.46): manifest + icons make Tabut Web installable
// as a standalone app from Chrome/Edge, like WhatsApp Web.
export const metadata: Metadata = {
  title: "Tabut Web",
  description:
    "Tabut Web — use Tabut on your computer. Log in with your username and password, or scan the link code from Tabut on your phone.",
  manifest: "/manifest.webmanifest",
  applicationName: "Tabut",
  appleWebApp: {
    capable: true,
    title: "Tabut",
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: { url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
  },
  other: {
    // Next emits mobile-web-app-capable; older iOS Safari
    // wants the apple- prefixed name too.
    "apple-mobile-web-app-capable": "yes",
  },
};

export const viewport: Viewport = {
  themeColor: "#181819",
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="dark">
      <body>
        <PwaSetup />
        <MotionConfig reducedMotion="user">{children}</MotionConfig>
      </body>
    </html>
  );
}
