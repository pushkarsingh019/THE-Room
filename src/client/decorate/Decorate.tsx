// Decorate mode: the tray along the bottom with the furniture and the room's colours, a place to ask for something, and
// the handles of the piece in hand. How a piece is carried is in hands.ts; what can be chosen from is in swatches.ts.
import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Finish } from "../../shared/finishes";
import { isPiece, PIECES, type PieceProps } from "../../shared/pieces";
import type { Obj } from "../../shared/doc";
import { Icon } from "../icons";
import { furniture } from "../lifelike/Backdrop";
import { cloth, eye, onPainted } from "../lifelike/run";
import { colourOf, PiecePic, useKinds } from "../lifelike/pieces/Pic";
import { eyeAt, seenBy } from "../lifelike/pieces/place";
import { BAR, change, decorate, get, keepClear, stageCentre, subscribe, undo, useStore } from "../store";
import { AskBar } from "./AskBar";
import { byHandle, fromTray, handsOn, pick, press, putInBox, recolour, resize, takeOne, turn, wasPulled } from "./hands";
import { COLOURS, SWATCHES } from "./swatches";

export const Decorate = memo(function Decorate() {
  const on = useStore((s) => s.decorating && !!s.doc && !!s.me && s.phase !== "locked");
  return on ? <Decorating /> : null;
});

/** What is called "a leafy plant" is "leafy plant" under its picture. */
export const shortName = (kind: string) => (PIECES[kind]?.name ?? "").replace(/^(an?|the) /, "");

const coarse = matchMedia("(pointer: coarse)");
const typing = () => !!document.activeElement?.closest("input, textarea, form.ask-key");

function Decorating() {
  const tray = useRef<HTMLElement>(null);
  useEffect(() => handsOn(document.querySelector<HTMLElement>(".stage")!), []);
  useEffect(() => {
    const el = tray.current!;
    // the room moves up a little, so that nothing on the table is behind the tray
    const tall = () => get().vh - el.offsetTop + 8;
    const watching = () => {
      document.documentElement.style.setProperty("--tray", `${innerHeight - el.offsetTop}px`);
      glide(tall);
    };
    watching();
    const watch = new ResizeObserver(watching);
    watch.observe(el);
    addEventListener("resize", watching);
    return () => {
      watch.disconnect();
      removeEventListener("resize", watching);
      glide(() => BAR);
    };
  }, []);
  useEffect(() => {
    // from the keyboard, opening the tray puts you in it, and closing it puts you back at the drawer
    if (!typing()) tray.current?.querySelector<HTMLElement>("[role=tab][aria-selected=true]")?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => {
      const s = get();
      if (e.key === "Escape" && !s.selected && !s.spot && !s.panel && !s.focus && !s.following && !typing()) decorate(false);
    };
    // (before the room's own keys, which would let go of what is in hand first)
    addEventListener("keydown", key, true);
    return () => {
      removeEventListener("keydown", key, true);
      requestAnimationFrame(() => document.activeElement === document.body && document.querySelector<HTMLElement>(".drawer-btn")?.focus({ preventScroll: true }));
    };
  }, []);
  return (
    <>
      <InHand />
      <Tray at={tray} />
    </>
  );
}

// ---------------------------------------------------------------- making room for the tray

let clear = BAR;
let gliding = 0;
function glide(to: () => number) {
  cancelAnimationFrame(gliding);
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let last = performance.now();
  const go = (t: number) => {
    const k = calm ? 1 : 1 - Math.exp(-Math.min(60, Math.max(0, t - last)) / 85);
    last = t;
    clear = Math.abs(to() - clear) < 0.6 ? to() : clear + (to() - clear) * k;
    keepClear(clear);
    gliding = clear === to() ? 0 : requestAnimationFrame(go);
  };
  gliding = requestAnimationFrame(go);
}

// ---------------------------------------------------------------- the tray

type Tab = "furniture" | Finish;
const TABS: [Tab, string][] = [
  ["furniture", "furniture"],
  ["paint", "wall"],
  ["cloth", "sofa"],
  ["wood", "table"],
];

const Tray = memo(function Tray({ at }: { at: React.RefObject<HTMLElement | null> }) {
  const [tab, setTab] = useState<Tab>("furniture");
  const tabs = useRef<HTMLDivElement>(null);
  const go = (by: number) => {
    const i = (TABS.findIndex(([t]) => t === tab) + by + TABS.length) % TABS.length;
    setTab(TABS[i]![0]);
    tabs.current?.querySelectorAll<HTMLElement>("[role=tab]")[i]?.focus();
  };
  return (
    <section className="tray" ref={at} data-ui aria-label="decorate the room">
      <div className="tray-head">
        <div className="tray-tabs" role="tablist" aria-label="what to change" ref={tabs}>
          {TABS.map(([t, name]) => (
            <button
              key={t}
              role="tab"
              id={`tab-${t}`}
              aria-selected={t === tab}
              aria-controls="tray-row"
              tabIndex={t === tab ? 0 : -1}
              onClick={() => (setTab(t), t !== "furniture" && pick(null))}
              onKeyDown={(e) => {
                const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
                if (by) (e.preventDefault(), go(by));
              }}
            >
              {t !== "furniture" && <span>the </span>}
              {name}
            </button>
          ))}
        </div>
        <button className="tray-undo" onClick={undo} title="undo what you did last" aria-label="undo">
          <Icon name="undo" size={19} />
          <span>undo</span>
        </button>
        <button className="solid" onClick={() => decorate(false)}>
          done
        </button>
      </div>
      <Row key={tab} tab={tab}>
        {tab === "furniture" ? <Kinds /> : <Finishes of={tab} />}
      </Row>
      <div className="tray-ask">
        <AskBar />
      </div>
      <p className="tray-box" aria-hidden>
        <Icon name="trash" size={24} /> let go to take it away
      </p>
    </section>
  );
});

/** What there is, side by side. There may be more than fits: then it fades out at that side, and an ordinary mouse wheel moves it. */
function Row({ tab, children }: { tab: Tab; children: React.ReactNode }) {
  const row = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState("");
  const look = () => {
    const el = row.current;
    if (!el) return;
    const left = el.scrollLeft > 4;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setMore(`${left ? "left" : ""} ${right ? "right" : ""}`.trim());
  };
  useEffect(() => {
    look();
    const watch = new ResizeObserver(look);
    watch.observe(row.current!);
    return () => watch.disconnect();
  });
  return (
    <div
      className="tray-row"
      id="tray-row"
      role="tabpanel"
      aria-labelledby={`tab-${tab}`}
      ref={row}
      data-more={more}
      onScroll={look}
      onWheel={(e) => {
        if (!e.deltaX && !e.shiftKey) e.currentTarget.scrollLeft += e.deltaY * (e.deltaMode ? 24 : 1);
      }}
    >
      {children}
    </div>
  );
}

function Kinds() {
  const kinds = useKinds();
  const me = useStore((s) => s.me);
  const mine = useStore((s) => (s.me ? s.people?.[s.me].color : undefined));
  const out = useStore((s) =>
    Object.values(s.doc?.objects ?? {})
      .filter((o) => isPiece(o) && !o.boxed && PIECES[o.props.kind]?.single)
      .map((o) => o.props.kind)
      .join(),
  );
  if (!kinds) return null;
  return Object.values(PIECES)
    .filter((k) => kinds[k.id])
    .map((k) => (
      <button
        key={k.id}
        className="kind"
        onPointerDown={(e) => fromTray(k.id, e)}
        // (what was pulled out of the tray has been put somewhere already)
        onClick={() => !wasPulled() && takeOne(k.id)}
        aria-label={k.single && out.split(",").includes(k.id) ? `${k.name}, in the room` : `put ${k.name} in the room`}
      >
        <PiecePic kind={k.id} who={k.who ? (me ?? undefined) : undefined} colour={k.who ? mine : null} />
        <span>{shortName(k.id)}</span>
      </button>
    ));
}

const KEPT: Record<Finish, string> = { paint: "paint", cloth: "cloth", wood: "wood" };

function Finishes({ of }: { of: Finish }) {
  const now = useStore((s) => s.doc!.look[of]);
  const build = useStore((s) => s.build);
  const all = SWATCHES[of];
  // (asked for in words, it can be a colour that is not among these)
  const list = all.some((c) => c.colour === now) ? all : [...all, { name: "this one", colour: now }];
  return list.map((c) => (
    <button
      key={c.name}
      className="finish"
      aria-pressed={c.colour === now}
      aria-label={`${KEPT[of]}: ${c.name}`}
      onClick={() => c.colour !== now && change([{ op: "look", set: { [of]: c.colour } }], { undo: [{ op: "look", set: { [of]: now } }] })}
    >
      <i style={{ backgroundImage: `url(/room/swatch-${of}.webp?v=${build})`, backgroundColor: c.colour || undefined }} className={c.colour ? "" : `made-${of}`} />
      <span>{c.name}</span>
    </button>
  ));
}

// ---------------------------------------------------------------- the piece in hand

function InHand() {
  const id = useStore((s) => {
    const o = s.selected ? s.doc?.objects[s.selected] : null;
    return isPiece(o) && !o.boxed ? o.id : null;
  });
  return id ? <Handles key={id} id={id} /> : null;
}

const swatchColour = (hex: string) => `rgb(${cloth(hex).map((v) => Math.round(255 * Math.min(1, v * 0.6) ** (1 / 2.2))).join()})`;

const Handles = memo(function Handles({ id }: { id: string }) {
  const o = useStore((s) => s.doc?.objects[id]) as (Obj & { props: PieceProps }) | undefined;
  const people = useStore((s) => s.people);
  const dragging = useStore((s) => s.dragging);
  const [colours, setColours] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    // It stays on what is painted, and that also moves by itself: the eye wanders a little with the mouse.
    const place = () => {
      const s = get();
      const o = s.doc?.objects[id];
      const [f, b] = [frame.current, bar.current];
      if (!isPiece(o) || !f || !b) return;
      const box = furniture()?.boxOf(id) ?? o;
      const c = stageCentre(s);
      const z = s.view.zoom;
      const [x, y] = [(box.x - s.view.cx) * z + c.x, (box.y - s.view.cy) * z + c.y];
      let h = box.h * z;
      // the foot of what lies on the sofa is behind the table
      if (o.props.on === "sofa") h = Math.min(h, (seenBy(eyeAt(eye), [0, -0.5, 0.74]).y - s.view.cy) * z + c.y - y);
      const w = box.w * z;
      f.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      f.style.width = `${w}px`;
      f.style.height = `${h}px`;
      b.classList.remove("beside");
      let [bw, bh] = [b.offsetWidth, b.offsetHeight];
      const floor = document.querySelector<HTMLElement>(".tray")?.offsetTop ?? s.vh;
      const over = y - (coarse.matches ? 20 : 58) - bh; // (over the handle that turns it, where there is one)
      const under = y + h + 20;
      let [left, top] = [x + w / 2 - bw / 2, over >= 8 ? over : under];
      if (over < 8 && under + bh > floor - 6) {
        // no room over it or under it (a phone on its side): beside it, and narrower, or one could not see what one changes
        b.classList.add("beside");
        [bw, bh] = [b.offsetWidth, b.offsetHeight];
        left = s.vw - (x + w) > x ? x + w + 16 : x - bw - 16;
        top = Math.min(y, floor - bh - 8);
      }
      const within = (at: number, most: number) => Math.round(Math.max(8, Math.min(most, at)));
      b.style.transform = `translate3d(${within(left, s.vw - bw - 8)}px, ${within(top, Infinity)}px, 0)`;
    };
    place();
    const off = [onPainted(place), ...(furniture() ? [] : [subscribe(place)])];
    return () => off.forEach((f) => f());
  }, [id, colours]);

  if (!o) return null;
  const is = PIECES[o.props.kind]!;
  const p = o.props;
  const wears = colourOf(p);
  const name = shortName(p.kind);
  // from the keyboard one comes here from the piece itself, and goes back to it
  const back = (e: React.KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    document.querySelector<HTMLElement>(`[data-piece="${id}"]`)?.focus({ preventScroll: true });
  };
  return (
    <div className={`in-hand ${dragging ? "moving" : ""}`} role="group" aria-label={is.name}>
      <div className="in-hand-frame" ref={frame}>
        {is.turns > 1 && (
          <div className="handle rotate" data-handle="turn" data-ui title="turn" onPointerDown={(e) => byHandle("turn", id, e)}>
            <Icon name="turn" size={15} />
          </div>
        )}
        <div className="handle resize" data-handle="size" data-ui title="bigger or smaller" onPointerDown={(e) => byHandle("size", id, e)}>
          <Icon name="grip" size={15} />
        </div>
      </div>
      <div className="in-hand-bar" data-ui ref={bar} onKeyDown={back}>
        {colours && (
          <div className="in-hand-colours" role="group" aria-label={`the colour of the ${name}`}>
            {!is.who && <button className="dot made" aria-label="as it was made" title="as it was made" aria-pressed={!wears} onClick={() => recolour(id, { colour: null })} />}
            {is.who &&
              (["a", "b"] as const).map((u) => (
                <button
                  key={u}
                  className="dot"
                  style={{ background: swatchColour(people?.[u].color ?? "") }}
                  aria-label={`${people?.[u].name}'s colour`}
                  title={`${people?.[u].name}'s`}
                  aria-pressed={p.who === u && !p.colour}
                  onClick={() => recolour(id, { who: u })}
                />
              ))}
            {is.colour &&
              COLOURS.map((c) => <button key={c.name} className="dot" style={{ background: swatchColour(c.colour) }} aria-label={c.name} title={c.name} aria-pressed={p.colour === c.colour} onClick={() => recolour(id, { colour: c.colour })} />)}
          </div>
        )}
        <div className="in-hand-do">
          <button onClick={() => resize(id, -1)} aria-label="smaller" title="smaller" aria-keyshortcuts="-">
            <Icon name="minus" />
          </button>
          <button onClick={() => resize(id, 1)} aria-label="bigger" title="bigger" aria-keyshortcuts="+">
            <Icon name="plus" />
          </button>
          {is.turns > 1 && (
            <button onClick={() => turn(id, 2)} aria-label="turn it round a little" title="turn" aria-keyshortcuts="[ ]">
              <Icon name="turn" />
            </button>
          )}
          {(is.who || is.colour) && (
            <button onClick={() => setColours((v) => !v)} aria-label="colour" title="colour" aria-expanded={colours}>
              <i className={`dot ${wears ? "" : "made"}`} style={wears ? { background: swatchColour(wears) } : undefined} />
            </button>
          )}
          {is.light && (
            <button onClick={() => press(id)} aria-label={p.lit ? "switch it off" : "switch it on"} title={p.lit ? "switch it off" : "switch it on"} aria-pressed={!!p.lit}>
              <Icon name="bulb" />
            </button>
          )}
          <button onClick={() => (putInBox(id), pick(null))} aria-label="take it away" title="take it away (Delete)" aria-keyshortcuts="Delete">
            <Icon name="trash" />
          </button>
        </div>
      </div>
    </div>
  );
});
