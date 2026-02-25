import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "DB-Nexus Dashboard",
  description: "Upload PDF and publish public API",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja">
      <body>{children}</body>
    </html>
  );
}
