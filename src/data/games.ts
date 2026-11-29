import type { StaticImageData } from "next/image";
import b7Cover from "@/assets/games/b7.png";
import napTimeHeistCover from "@/assets/games/nap-time-heist.jpg";

export interface Game {
  name: string;
  description: string;
  href: string;
  /** 1200x630 cover (the game's own share image works), kept in src/assets/games. */
  cover: StaticImageData;
  coverAlt: string;
  tags: string[];
}

/** Shown on /games in this order. To add a game: drop its cover in src/assets/games and add an entry. */
export const games: Game[] = [
  {
    name: "B7",
    description:
      "Gummy critters with noodle arms team up inside an office vending machine to get the snack into the bin before the human pulls the plug.",
    href: "https://b7.fail",
    cover: b7Cover,
    coverAlt: "The B7 price-tag logo next to a glowing vending machine full of snacks and critters",
    tags: ["1–4 players", "Co-op", "Free in your browser"],
  },
  {
    name: "Nap Time Heist",
    description:
      "Babies vs. nap time. Climb out of your cot, sneak past the teacher and break out of daycare before nap time ends.",
    href: "https://naptimeheist.com",
    cover: napTimeHeistCover,
    coverAlt: "A baby peeks out of its cot while the daycare teacher looks away",
    tags: ["1–6 players", "Co-op", "Free in your browser"],
  },
];
