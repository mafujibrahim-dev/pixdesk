import type { MetadataRoute } from "next";
import { BRAND } from "@/lib/brand";
import { messages } from "@/lib/i18n";

/** Web app manifest (/manifest.webmanifest): installable on Android, desktop Chrome and Edge. */
export default function manifest(): MetadataRoute.Manifest {
  const t = messages.pwa;
  return {
    name: messages.app.name,
    short_name: messages.app.name,
    description: messages.app.tagline,
    id: "/",
    start_url: "/my-day",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: BRAND.background,
    theme_color: BRAND.primary,
    icons: [
      { src: "/icons/192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      {
        name: t.shortcutMyDay,
        url: "/my-day",
        icons: [{ src: "/icons/192.png", sizes: "192x192" }],
      },
      {
        name: t.shortcutClient,
        url: "/clients?new=1",
        icons: [{ src: "/icons/192.png", sizes: "192x192" }],
      },
      {
        name: t.shortcutPayment,
        url: "/payments?new=1",
        icons: [{ src: "/icons/192.png", sizes: "192x192" }],
      },
    ],
  };
}
