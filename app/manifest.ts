import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "FuelTiming · Brisbane",
    short_name: "FuelTiming",
    description: "Compare Brisbane fuel prices, explore price cycles and follow your usual station.",
    lang: "en-AU",
    id: "/",
    scope: "/",
    start_url: "/",
    display: "standalone",
    background_color: "#f4f7f5",
    theme_color: "#07533e",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
