import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter/index.css";
import "@fontsource-variable/manrope/index.css";
import "./globals.css";
export const metadata: Metadata = {
  title: "FuelTiming · Queensland",
  icons: { apple: "/icon-192.png" },
  appleWebApp: { capable: true, title: "FuelTiming" },
  description:
    "Compare fuel prices near your usual station, replay Brisbane price cycles and check past alerts.",
};
export const viewport: Viewport = { themeColor: "#07533e" };
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-AU">
      <body>{children}</body>
    </html>
  );
}
