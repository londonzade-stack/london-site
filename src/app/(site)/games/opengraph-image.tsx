import { ogContentType, ogSize, renderOgCard } from "@/lib/og";

export const alt = "London Zade — Games. Co-op games, free in your browser.";
export const size = ogSize;
export const contentType = ogContentType;

export default function Image() {
  return renderOgCard({
    eyebrow: "Games",
    title: "Co-op games, free in your browser.",
    description: "Games I've made. Grab some friends and play.",
    path: "/games",
  });
}
