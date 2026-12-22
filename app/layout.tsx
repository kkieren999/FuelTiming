import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter/index.css";
import "@fontsource-variable/manrope/index.css";
import "./globals.css";
export const metadata: Metadata = {
  title: "FuelTiming · Brisbane",
  description:
    "Replay Brisbane petrol prices, compare offers and check how a fuel timing signal performed.",
};
export const viewport: Viewport = { themeColor: "#07533e" };
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-AU">
      <body>{children}</body>
    </html>
  );
}
