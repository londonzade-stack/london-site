import type { StaticImageData } from "next/image";
import articleCover from "@/assets/x/article-cookie-cutters.jpg";
import avatar from "@/assets/x/avatar.jpg";
import b7LaunchClip from "@/assets/x/b7-launch-clip.jpg";
import babyTalkClip from "@/assets/x/baby-talk-clip.jpg";
import beatTheSystem1 from "@/assets/x/beat-the-system-1.jpg";
import beatTheSystem2 from "@/assets/x/beat-the-system-2.jpg";
import jetWithMom from "@/assets/x/jet-with-mom.jpg";

export const X_PROFILE = { name: "Londo", handle: "londonzade__", avatar, verified: true };

export interface XQuote {
  /** Omit for my own posts */
  author?: { name: string; handle: string };
  text: string;
  date: string;
  thumb?: StaticImageData;
  video?: boolean;
}

export interface XPost {
  /** Status id from the post's URL: x.com/londonzade__/status/<id> */
  id: string;
  /** ISO timestamp of the post */
  date: string;
  text?: string;
  media?: { src: StaticImageData; alt: string; video?: boolean }[];
  article?: { title: string; cover: StaticImageData };
  quote?: XQuote;
  /** My own follow-up reply, shown as a thread under the post */
  reply?: string;
}

/**
 * Posts in the homepage's scrolling strip, in order. A snapshot of each post (X needs a login to embed live).
 * To add one: copy its text and date from X, and put any image in src/assets/x.
 */
export const xPosts: XPost[] = [
  {
    id: "1938021419339632765",
    date: "2025-06-25T23:48:07Z",
    text: "got to show my mom the jet I fly for work 🛩️ God is good",
    media: [{ src: jetWithMom, alt: "London and his mom on the ramp beside the jet's airstair at sunset" }],
  },
  {
    id: "2112637795395056059",
    date: "2026-10-20T20:11:15Z",
    text: "be unlarpable",
  },
  {
    id: "2114177875037290866",
    date: "2026-10-25T02:10:59Z",
    article: {
      title: "Everyone Wants to Make Money With AI. My Mama Just Wanted Cookie Cutters.",
      cover: articleCover,
    },
  },
  {
    id: "2126849519757443436",
    date: "2026-11-29T01:23:35Z",
    text: "Your voice turns into a baby’s in voice chat 🍼\n\n6 players, one daycare, zero nap time. Free in your browser.\n\nFunniest clip gets a free skin pack 👀",
    quote: {
      text: "holy shit... we dropped baby talk in game chat 🍼\n\nfor FREE naptimeheist.com",
      date: "2026-11-29T01:09:41Z",
      thumb: babyTalkClip,
      video: true,
    },
  },
  {
    id: "2114371412521607210",
    date: "2026-10-25T15:00:02Z",
    text: "people really buying the new iPhone just to see their apps got 0 users on two screens\n\n(fixing to be me)",
  },
  {
    id: "2094465240670867600",
    date: "2026-08-31T16:40:01Z",
    text: "what’s the difference",
    quote: {
      author: { name: "Telegram Messenger", handle: "telegram" },
      text: "I'd rather be a stripper than a vibe coder",
      date: "2026-08-31T15:45:17Z",
    },
  },
  {
    id: "2002465759625424902",
    date: "2025-12-20T19:46:55Z",
    text: "beat the system",
    media: [
      { src: beatTheSystem1, alt: "McDonald's kiosk redeeming 10 McNuggets for 6000 points, $0.00" },
      { src: beatTheSystem2, alt: "Kiosk checkout screen showing a $0.00 total" },
    ],
  },
  {
    id: "1992110595475464213",
    date: "2025-11-22T05:59:12Z",
    text: "people ask me if i think ai is gonna take my job",
    reply: "lets see ai listen to last friday night by katy perry while landing a jet after drinking its 3rd red bull of the day",
  },
  {
    id: "1988219423904460964",
    date: "2025-11-11T12:17:04Z",
    text: "climb and maintain flight level 320\n\ncap where we eating dinner",
    quote: {
      author: { name: "Dave", handle: "tufdave" },
      text: "Without naming your job, tell me something you say 20 times per day at work",
      date: "2025-11-10T16:25:56Z",
    },
  },
  {
    id: "2126451006355411397",
    date: "2026-11-27T23:00:02Z",
    text: "Every office has one. 🥤\nWe made a co-op vending machine game…\n\nFree to play in your browser > B7.fail",
    media: [{ src: b7LaunchClip, alt: "B7 gameplay clip", video: true }],
  },
];
