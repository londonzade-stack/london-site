import Image from "next/image";
import { games } from "@/data/games";
import { pageMetadata } from "@/lib/metadata";

export const metadata = pageMetadata({
  title: "Games — London Zade",
  description: "Games I've made. Free to play, right in your browser.",
  path: "/games",
});

const domain = (href: string) => new URL(href).hostname.replace(/^www\./, "");

export default function GamesPage() {
  return (
    <div>
      <header className="page-head">
        <h1 className="page-title">Games</h1>
        <p className="page-sub">Games I&apos;ve made. Free to play, right in your browser.</p>
      </header>
      <ul className="game-grid">
        {games.map((game, i) => (
          <li key={game.name}>
            <a href={game.href} target="_blank" rel="noopener noreferrer" className="game glass-surface">
              <span className="game-cover">
                <Image
                  src={game.cover}
                  alt={game.coverAlt}
                  sizes="(min-width: 640px) 360px, 100vw"
                  placeholder="blur"
                  priority={i < 2}
                />
              </span>
              <span className="game-body">
                <span className="game-head">
                  <span className="game-name">{game.name}</span>
                  <span className="game-play">
                    {domain(game.href)} <i aria-hidden="true">&#8599;</i>
                  </span>
                </span>
                <span className="game-desc">{game.description}</span>
                <span className="game-tags">
                  {game.tags.map((tag) => (
                    <span key={tag}>{tag}</span>
                  ))}
                </span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
