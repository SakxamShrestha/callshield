import type { Metadata } from "next";

import "./globals.css";

export const metadata: Metadata = {
  title: "CallShield",
  description: "Real-time scam-call defense built on the Gemini Live API",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
