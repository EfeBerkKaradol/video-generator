import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin", "latin-ext"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Reels Stüdyo",
  description: "Fikirden Reels promptu, kalite kontrol ve paylaşım paneli",
  robots: { index: false, follow: false },
};

/** Panel yalnızca bu adreslere istek atabilir; tarayıcıdaki anahtarlar başka yere gönderilemez. */
const CONNECT = "connect-src 'self' blob: https://ai-gateway.vercel.sh https://graph.instagram.com https://*.cloudfront.net https://*.higgsfield.ai";

export const viewport: Viewport = { themeColor: "#0b0b0c" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="tr" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <head>
        <meta httpEquiv="Content-Security-Policy" content={CONNECT} />
      </head>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
