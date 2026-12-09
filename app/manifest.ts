import type { MetadataRoute } from "next";

// Installable shell: local projects open from the home screen and work offline (PRD §7.1).
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Truefield",
    short_name: "Truefield",
    description: "Turn raw data into clear, explainable charts for your own slides and assignments.",
    start_url: "/projects",
    display: "standalone",
    background_color: "#fafafa",
    theme_color: "#fafafa",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
  };
}
