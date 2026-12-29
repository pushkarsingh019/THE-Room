// A sticker on the wall, and the small picture of one in the drawer and the box.
import { memo, useEffect, useState } from "react";
import type { Obj } from "../../shared/doc";
import { DOTS, stickerArt } from "../stickers";
import { cutAlready, cutOut } from "./cut-out";
import { again, pic } from "./pic";

export const Sticker = memo(function Sticker({ obj }: { obj: Obj }) {
  const art = stickerArt(String(obj.props.kind));
  if ("pin" in art) return <img className="sticker pin" src={pic(`stickers/${art.pin}`)} onError={again} alt={art.pin} draggable={false} decoding="async" />;
  return <Vinyl key={art.emoji} emoji={art.emoji} dots={DOTS.wall} className="sticker vinyl" />;
});

export function StickerThumb({ kind }: { kind: string }) {
  const art = stickerArt(kind);
  if ("pin" in art) return <img className="thumb sticker-thumb" src={pic(`stickers/${art.pin}-small`)} onError={again} alt="" loading="lazy" decoding="async" />;
  return <Vinyl key={art.emoji} emoji={art.emoji} dots={DOTS.small} className="thumb sticker-thumb" />;
}

/** Its place stays empty until it has been cut out; then it comes up. */
function Vinyl({ emoji, dots, className }: { emoji: string; dots: number; className: string }) {
  const [url, setUrl] = useState(() => cutAlready(emoji, dots)?.url);
  const [late] = useState(!url);
  useEffect(() => {
    let gone = false;
    void cutOut(emoji, dots).then((c) => gone || setUrl(c.url));
    return () => {
      gone = true;
    };
  }, [emoji, dots]);
  if (!url) return <span className={className} />;
  return <img className={`${className} ${late ? "come-up" : ""}`} src={url} alt={dots === DOTS.wall ? emoji : ""} draggable={false} decoding="async" />;
}
