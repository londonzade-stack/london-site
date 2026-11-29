import Image from "next/image";
import type { CSSProperties } from "react";
import { X_PROFILE, xPosts, type XPost } from "@/data/x-posts";

/** Card width + gap (px) and scroll speed (px/s) — together they set the loop's duration. */
const CARD_STRIDE = 336;
const SPEED = 40;
/** Each half of the loop repeats the posts until it's wider than any screen, so no gap ever shows. */
const SET_REPEAT = Math.max(1, Math.ceil(2560 / (xPosts.length * CARD_STRIDE)));

const TZ = "America/New_York";
const thisYear = new Intl.DateTimeFormat("en-US", { year: "numeric", timeZone: TZ }).format(new Date());
const fmtDay = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: TZ });
const fmtFull = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: TZ });
/** Like X: "Oct 25" this year, "Jun 25, 2025" before that. */
const when = (iso: string) => {
  const d = new Date(iso);
  return fmtFull.format(d).endsWith(thisYear) ? fmtDay.format(d) : fmtFull.format(d);
};
const statusUrl = (id: string) => `https://x.com/${X_PROFILE.handle}/status/${id}`;

function XLogo() {
  return (
    <svg className="xp-logo" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

function Verified() {
  return (
    <svg className="xp-verified" viewBox="0 0 22 22" aria-label="Verified">
      <path d="M20.396 11c-.018-.646-.215-1.275-.57-1.816-.354-.54-.852-.972-1.438-1.246.223-.607.27-1.264.14-1.897-.131-.634-.437-1.218-.882-1.687-.47-.445-1.053-.75-1.687-.882-.633-.13-1.29-.083-1.897.14-.273-.587-.704-1.086-1.245-1.44S11.647 1.62 11 1.604c-.646.017-1.273.213-1.813.568s-.969.854-1.24 1.44c-.608-.223-1.267-.272-1.902-.14-.635.13-1.22.436-1.69.882-.445.47-.749 1.055-.878 1.688-.13.633-.08 1.29.144 1.896-.587.274-1.087.705-1.443 1.245-.356.54-.555 1.17-.574 1.817.02.647.218 1.276.574 1.817.356.54.856.972 1.443 1.245-.224.606-.274 1.263-.144 1.896.13.634.433 1.218.877 1.688.47.443 1.054.747 1.687.878.633.132 1.29.084 1.897-.136.274.586.705 1.084 1.246 1.439.54.354 1.17.551 1.816.569.647-.016 1.276-.213 1.817-.567s.972-.854 1.245-1.44c.604.239 1.266.296 1.903.164.636-.132 1.22-.447 1.68-.907.46-.46.776-1.044.908-1.681s.075-1.299-.165-1.903c.586-.274 1.084-.705 1.439-1.246.354-.54.551-1.17.569-1.816zM9.662 14.85l-3.429-3.428 1.293-1.302 2.072 2.072 4.4-4.794 1.347 1.246z" />
    </svg>
  );
}

function Byline({ date }: { date: string }) {
  return (
    <span className="xp-who">
      <span className="xp-name">
        {X_PROFILE.name}
        {X_PROFILE.verified && <Verified />}
      </span>
      <span className="xp-meta">
        @{X_PROFILE.handle} · {when(date)}
      </span>
    </span>
  );
}

function PostCard({ post, hidden }: { post: XPost; hidden: boolean }) {
  const big = !!post.text && post.text.length <= 40 && !post.article && !post.quote && !post.media && !post.reply;
  return (
    <a
      className={`xp${big ? " xp-big" : ""}`}
      href={statusUrl(post.id)}
      target="_blank"
      rel="noopener noreferrer"
      tabIndex={hidden ? -1 : undefined}
    >
      <span className="xp-head">
        <Image className="xp-avatar" src={X_PROFILE.avatar} alt="" width={36} height={36} />
        <Byline date={post.date} />
        <XLogo />
      </span>

      {post.text && <span className="xp-text">{post.text}</span>}

      {post.media && (
        <span className="xp-media" data-count={post.media.length}>
          {post.media.map((m) => (
            <span key={m.src.src} className="xp-media-item">
              <Image src={m.src} alt={hidden ? "" : m.alt} sizes={post.media!.length > 1 ? "150px" : "290px"} />
              {m.video && <i className="xp-play" aria-hidden="true">▶</i>}
            </span>
          ))}
        </span>
      )}

      {post.article && (
        <span className="xp-article">
          <Image src={post.article.cover} alt="" sizes="290px" />
          <span className="xp-kicker">Article</span>
          <span className="xp-article-title">{post.article.title}</span>
        </span>
      )}

      {post.quote && (
        <span className="xp-quote">
          {post.quote.thumb && (
            <span className="xp-quote-thumb">
              <Image src={post.quote.thumb} alt="" sizes="72px" />
              {post.quote.video && <i className="xp-play" aria-hidden="true">▶</i>}
            </span>
          )}
          <span className="xp-quote-body">
            <span className="xp-meta">
              {post.quote.author ? (
                <>
                  <b>{post.quote.author.name}</b> @{post.quote.author.handle}
                </>
              ) : (
                <b>{X_PROFILE.name}</b>
              )}{" "}
              · {when(post.quote.date)}
            </span>
            <span className="xp-quote-text">{post.quote.text}</span>
          </span>
        </span>
      )}

      {post.reply && (
        <span className="xp-reply">
          <span className="xp-thread" aria-hidden="true" />
          <span className="xp-reply-body">
            <span className="xp-meta">
              <b>{X_PROFILE.name}</b> replied
            </span>
            <span className="xp-text">{post.reply}</span>
          </span>
        </span>
      )}
    </a>
  );
}

/** Endless right-to-left strip of X posts. Pure CSS: the track holds two identical halves and slides by one half. */
export function XPosts() {
  const half = Array.from({ length: SET_REPEAT }, () => xPosts).flat();
  const style = { "--xp-duration": `${(half.length * CARD_STRIDE) / SPEED}s` } as CSSProperties;

  return (
    <div className="xposts">
      <div className="wrap xposts-head reveal">
        <span className="xposts-label">
          <span className="node" aria-hidden="true" />
          Posts
        </span>
        <a href={`https://x.com/${X_PROFILE.handle}`} target="_blank" rel="noopener noreferrer">
          @{X_PROFILE.handle} <i aria-hidden="true">↗</i>
        </a>
      </div>
      <div className="xp-marquee reveal" style={style} role="region" aria-label="Posts on X">
        <div className="xp-track">
          {[0, 1].map((h) => (
            <ul key={h} className="xp-set">
              {half.map((post, i) => {
                const hidden = h > 0 || i >= xPosts.length; // only the first copy is read out / tabbable
                return (
                  <li key={`${post.id}-${i}`} aria-hidden={hidden || undefined}>
                    <PostCard post={post} hidden={hidden} />
                  </li>
                );
              })}
            </ul>
          ))}
        </div>
      </div>
    </div>
  );
}
