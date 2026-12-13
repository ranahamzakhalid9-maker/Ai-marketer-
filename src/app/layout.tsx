import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "AI Marketing Manager", template: "%s · AI Marketing Manager" },
  description: "An autonomous AI marketing department for Instagram Reels.",
};

export const viewport: Viewport = { themeColor: "#08080b", colorScheme: "dark" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-dvh antialiased">{children}</body>
    </html>
  );
}
