// A small real picture of a kind of furniture, in the colour it wears: for the tray, for the box, and for a browser that
// cannot paint the room.
import { memo, useEffect, useState } from "react";
import { isPiece, modelOf, PIECES, type PieceProps } from "../../../shared/pieces";
import { get, useStore } from "../../store";
import { dyed } from "../run";

/** What its picture shows: the middle of it across and up from where it stands, and half its width, in metres. */
export type Kinds = Record<string, [number, number, number]>;
let asked: Promise<Kinds> | null = null;

/** The kinds there are pictures of. The rest are not offered. */
export function useKinds(): Kinds | null {
  const [kinds, setKinds] = useState<Kinds | null>(null);
  const build = useStore((s) => s.build);
  useEffect(() => {
    if (!build) return;
    let gone = false;
    asked ??= fetch(`/room/pieces/kinds.json?v=${build}`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))));
    asked.then(
      (k) => !gone && setKinds(k),
      () => (asked = null),
    );
    return () => void (gone = true);
  }, [build]);
  return kinds;
}

const css = (kind: string, hex: string) => {
  // (as it is in the room: a person's colour as cloth, against the grey it was photographed in)
  const c = dyed(kind, hex).map((v) => Math.round(255 * Math.min(1, v) ** (1 / 2.2)));
  return `rgb(${c.join()})`;
};

/** The colour a piece wears, or null when it is as it was made. */
export function colourOf(p: Pick<PieceProps, "kind" | "who" | "colour">): string | null {
  return p.colour ?? (p.who ? (get().people?.[p.who].color ?? null) : null);
}

export const PiecePic = memo(function PiecePic({ kind, who, colour, className = "" }: { kind: string; who?: PieceProps["who"]; colour?: string | null; className?: string }) {
  const build = useStore((s) => s.build);
  const at = `/room/pieces/${modelOf({ kind, who })}`;
  const wears = colour && (PIECES[kind]?.who || PIECES[kind]?.colour);
  const mask = `url(${at}-worn.webp?v=${build})`;
  return (
    <span className={`piece-pic ${className}`}>
      <img src={`${at}.webp?v=${build}`} alt="" draggable={false} decoding="async" />
      {wears && <i style={{ background: css(kind, colour), maskImage: mask, WebkitMaskImage: mask }} />}
    </span>
  );
});

/** Something in the box, or wherever else a small picture of it is wanted. */
export const PieceThumb = memo(function PieceThumb({ id }: { id: string }) {
  const o = useStore((s) => s.doc?.objects[id]);
  useStore((s) => s.people);
  return isPiece(o) ? <PiecePic kind={o.props.kind} who={o.props.who} colour={colourOf(o.props)} className="thumb" /> : null;
});
