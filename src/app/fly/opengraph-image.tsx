import { ogContentType, ogSize, renderOgCard } from "@/lib/og";

export const alt = "London Zade — The Flight. From the flight line to the flight deck.";
export const size = ogSize;
export const contentType = ogContentType;

export default function Image() {
  return renderOgCard({
    eyebrow: "The Flight",
    title: "From the flight line to the flight deck.",
    description: "Five airplanes, one career. Scroll to ride along.",
    path: "/fly",
  });
}
