/** The app's name and icons for the Home Screen. An iPhone needs this for notifications. */
import type { MetadataRoute } from "next";
import { APP_NAME, CANVAS_COLOUR, CHURCH_NAME } from "@/lib/site";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: APP_NAME,
    short_name: APP_NAME,
    description: `Rides to church for ${CHURCH_NAME}, Peterborough.`,
    start_url: "/",
    display: "standalone",
    background_color: CANVAS_COLOUR,
    theme_color: CANVAS_COLOUR,
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
