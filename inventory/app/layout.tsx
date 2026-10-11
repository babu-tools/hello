import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "STOCKROOM | 店舗在庫・発注管理",
  description: "飲食店の在庫と発注をひと目で管理。",
  other: {
    "codex-preview": "development",
  },
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ja">
      <body className="antialiased">{children}</body>
    </html>
  );
}
