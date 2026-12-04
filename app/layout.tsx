import type { Metadata } from "next";
import { settings } from "@/lib/db";
import { defaults } from "@/lib/config";
import "./globals.css";
export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  let s = defaults;
  try {
    s = await settings();
  } catch {}
  return {
    title: `${s.businessName} | ${s.labels.heroTitle}`,
    description: s.intro,
  };
}
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
