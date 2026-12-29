// Sitting at the table: with your camera on you can come in from your window and sit down, cut out of whatever is
// behind you and lit by the room. It is only a way of showing the picture: what is sent between the two of you is the
// same either way. Who sits here, and when they can be seen, is decided in stay.ts; here it is carried out.
import { memo, useEffect, useRef, useState } from "react";
import type { UserId } from "../../shared/doc";
import { faceOf } from "../call";
import { watchPictures } from "../frames";
import { get, isHere, onAir, presence, select, set, subscribe, toast, useStore, type State } from "../store";
import { toPress } from "../decorate/hands";
import { beyondOf, steadier, type Beyond } from "./cut/beyond";
import { cut, forget, getReady, took, tryAgain, trying } from "./cut/cutter";
import { PersonPainter, type Light } from "./cut/paint";
import { shapeOf, shouldersOf, Steady, wholeOf, type Shape } from "./cut/person";
import { Again } from "./cut/again";
import { glowOn, headAt } from "./run";
import { Scoot } from "./scoot";
import { middleOf, seatOf, TABLE_EDGE, wayDown } from "./seat-place";
import { lookAfterMyPlace, moveTo } from "./sofa";
import { Stay, type Look } from "./stay";
import { onSofa } from "./whereis";

/** How wide a head is, in room units: about life size for someone just the other side of the table. */
const HEAD = 126;
/** Between these two, in room units, is the top of everybody's head, however high their camera stands. */
const TALL = 448;
const SHORT = 512;
/** How far below the table's edge a person goes on, so that nobody who rises a little shows where they end. */
const HIDDEN = 26;
const FPS = 26;
/** Your head begins to move the view when it has moved by this much (of 1), so that a quiet face does not keep the room painting. */
const NOD = 0.05;
/**
 * How much of a head has to be in the picture, from its middle to the side of the picture and against its width: for
 * somebody who sits down; for all of them to be told; and for them still to be shown. (0.5 is all of it, 0 a half.)
 */
const TO_SIT = 0.4;
const WHOLE = 0.2;
const HALF = -0.08;
/** After so long without a picture (in milliseconds) somebody may sit quite differently; and after so long, elsewhere. */
const A_MOMENT = 700;
const A_WHILE = 25_000;

const still = matchMedia("(prefers-reduced-motion: reduce)");

/** The stream that shows this person right now, if they are on the sofa. */
function sitting(s: State, user: UserId): MediaStream | null {
  if (!onSofa(s, user)) return null;
  return s.me === user ? s.local : (s.remote[faceOf(s, user) ?? ""] ?? null);
}

export const Seats = memo(function Seats() {
  const a = useStore((s) => sitting(s, "a"));
  const b = useStore((s) => sitting(s, "b"));
  // both of you are in: someone may well turn a camera on soon (a phone waits until one is on, to spare its battery)
  const both = useStore((s) => s.lit && !!s.me && isHere("a", s) && isHere("b", s));
  useEffect(() => {
    if (!both || matchMedia("(pointer: coarse)").matches) return;
    const t = setTimeout(getReady, 1500);
    return () => clearTimeout(t);
  }, [both]);
  useEffect(lookAfterMyPlace, []);
  useEffect(sayWhoCannot, []);
  if (!a && !b) return null;
  return (
    <div className="seats">
      {a && <Seat key={`a${a.id}`} user="a" stream={a} />}
      {b && <Seat key={`b${b.id}`} user="b" stream={b} />}
    </div>
  );
});

/** When a device cannot show the sofa, both of you are told, once: whoever chose to sit there is seen in their window on it. */
function sayWhoCannot(): () => void {
  let was = get();
  return subscribe(() => {
    const [before, is] = [was, get()];
    was = is;
    if (is.unable !== before.unable) presence(onAir());
    if (!is.unable && before.unable) tryAgain();
    if (is.unable && !before.unable) toast(is.unable === "slow" ? "This device is too slow to show the sofa. It shows you both in your windows." : "This device cannot show the sofa. It shows you both in your windows.");
    if (is.peers === before.peers) return;
    const plain = (s: State) => Object.values(s.peers).find((p) => p.user !== s.me && p.plain);
    const they = plain(is);
    if (they && !plain(before) && !is.unable) toast(`${is.people?.[they.user].name ?? "Their"}'s device cannot show the sofa. It shows you both in your windows.`);
  });
}

/**
 * The light on somebody who sits at x. Near a window it is that window's; in the middle it is some of each, so two who
 * sit close are lit alike.
 */
function lightAt(x: number): Light {
  const t = Math.min(1, Math.max(0, (x - 420) / 760));
  const [a, b] = [glowOn.a, glowOn.b];
  const mix = (p: number, q: number) => p + (q - p) * t;
  const sum = (c: readonly number[]) => c[0]! * 0.3 + c[1]! * 0.6 + c[2]! * 0.1;
  const [la, lb] = [sum(a.rim), sum(b.rim)];
  return {
    tint: [0, 1, 2].map((i) => mix(a.tint[i]!, b.tint[i]!)) as Light["tint"],
    bright: mix(a.bright, b.bright),
    left: a.rim.map((v) => v * 0.5 * (1 - 0.6 * t)) as Light["left"],
    right: b.rim.map((v) => v * 0.5 * (0.4 + 0.6 * t)) as Light["right"],
    shade: lb / Math.max(0.05, la + lb),
    dark: [0.42, 0.24],
  };
}

const Seat = memo(function Seat({ user, stream }: { user: UserId; stream: MediaStream }) {
  const body = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const grip = useRef<HTMLDivElement>(null);
  /** You can take hold of yourself, but not where that would be in the way of what you are watching. */
  const grasp = (low: number) => {
    const on = middleOf(get().doc);
    const mineAt = seatOf(get(), user);
    const under = on && mineAt + 165 > on.x && mineAt - 165 < on.x + on.w ? on.foot - low : 0;
    if (grip.current) grip.current.style.top = `${Math.max(crown.current, under)}px`;
    if (body.current) body.current.dataset.crown = String(Math.round(crown.current)); // (for decorate/hands.ts: who sits in front of what)
  };
  /** where the top of their head is, in room units, when nothing makes them sit lower */
  const crown = useRef(SHORT);
  /** and how much lower they sit right now */
  const lower = useRef(0);
  const held = useRef(false);
  const mine = useStore((s) => s.me === user);
  const there = useStore((s) => s.seated[user]);
  /** which canvas this is: one that the graphics chip has given up may never come back, and then another is taken */
  const [nth, setNth] = useState(0);
  const again = useRef(new Again());

  // Moving along the sofa. It paints while somebody moves, and rests when they have settled.
  const wake = useRef(() => {});
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    const scoot = new Scoot(seatOf(get(), user));
    let [raf, last, low] = [0, 0, 0];
    let here = false;
    const step = (t: number) => {
      raf = 0;
      const s = get();
      const to = seatOf(s, user);
      const dt = last ? Math.min(0.25, (t - last) / 1000) : 1 / 60;
      last = t;
      // somebody who only now sits down does so where they belong, and does not come sliding in
      if (!here || still.matches) scoot.jump(to);
      const p = scoot.step(to, dt, held.current);
      const down = wayDown(middleOf(s.doc), p.x, crown.current);
      low = !here || still.matches ? down : low + (down - low) * (1 - Math.exp(-dt / 0.32));
      here = s.seated[user];
      el.style.setProperty("--at", p.x.toFixed(2));
      el.style.setProperty("--down", (low - p.up).toFixed(2));
      el.style.setProperty("--lean", p.lean.toFixed(3));
      lower.current = low;
      grasp(low);
      if (!scoot.still(to) || Math.abs(down - low) > 0.3) raf = requestAnimationFrame(step);
      else last = 0;
    };
    const go = () => void (raf ||= requestAnimationFrame(step));
    wake.current = go;
    go();
    const off = subscribe(go);
    return () => {
      off();
      cancelAnimationFrame(raf);
    };
  }, [user]);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    void video.play().catch(() => {});
    const stay = new Stay();
    /** Shows what has been decided: whether they can be seen on the sofa. */
    const show = () => {
      const was = get().seated;
      if (was[user] === stay.there) return;
      if (!stay.there) afresh(); // (when they come back they do not come sliding in from where they were)
      set({ seated: { ...was, [user]: stay.there } });
    };
    /** whether pictures come */
    let live = false;
    const unwatch = watchPictures(video, (v) => void (live = v));
    /** whether the last picture could be cut out */
    let works = false;
    let hidden = false;
    const clock = setInterval(() => {
      const t = performance.now();
      if (document.hidden) return void (hidden = true);
      if (hidden) stay.back(t);
      hidden = false;
      if (live && !(works && painter)) trying();
      stay.time(t);
      show();
    }, 200);
    let painter: PersonPainter | null = null;
    let renew: ReturnType<typeof setTimeout> | undefined;
    // (the graphics chip can lose what it had, after a sleep for example: they are to be seen again when it is back)
    const without = () => {
      painter = null;
      stay.empty();
      show();
      clearTimeout(renew);
      renew = setTimeout(() => setNth((n) => n + 1), again.current.failed(performance.now()));
    };
    const begin = () => {
      clearTimeout(renew);
      try {
        painter = new PersonPainter(el);
      } catch {
        el.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext(); // (a browser has only so many to give)
        without();
      }
    };
    const lost = (e: Event) => {
      e.preventDefault(); // (else it would not be told when it is back)
      if (painter) without();
    };
    begin();
    el.addEventListener("webglcontextlost", lost);
    el.addEventListener("webglcontextrestored", begin);
    const picture = document.createElement("canvas");
    const pg = picture.getContext("2d")!;
    const width = new Steady(0.012, 0.9);
    const across = new Steady(0.035, 1.1);
    const top = new Steady(0.03, 1.1);
    const shoulders = new Steady(0.12, 1.4);
    const restX = new Steady(0, 9);
    const restY = new Steady(0, 9);
    let beyond: Beyond | null = null;
    let seen: Shape | null = null;
    /** the same when their whole head was last in the picture */
    let whole: Shape | null = null;
    let gone = false;
    let last = 0;
    let missed = 0;
    let shaped = 0;
    /** They are looked for as if they had never been seen (but for how large their head is, unless `all`). */
    const afresh = (all = false) => {
      seen = beyond = null;
      if (all) whole = null;
      for (const s of [width, across, top, shoulders]) s.reset();
    };
    const nod = { x: 0, y: 0, until: 0 };
    let timer: ReturnType<typeof setTimeout> | undefined;

    // (a picture is worked out once: a camera in a dim room gives half as many as there is time for)
    let fresh = true;
    let ticket = 0;
    const ticks = typeof video.requestVideoFrameCallback === "function";
    const tick = () => {
      fresh = true;
      ticket = video.requestVideoFrameCallback(tick);
    };
    if (ticks) tick();

    const step = async () => {
      if (gone) return;
      try {
        await look();
      } catch (err) {
        console.warn("a picture could not be cut out:", err);
        works = false;
        clearTimeout(timer);
        if (!gone) timer = setTimeout(() => void step(), 3000);
      }
    };
    const look = async () => {
      const t = performance.now();
      const next = () => {
        // (with nobody to be seen, a look now and then is enough; and a slow device needs a moment for the room, too)
        const every = painter && (stay.there || missed < 40) ? 1000 / FPS : 400;
        const took = performance.now() - t;
        if (!gone) timer = setTimeout(() => void step(), Math.max(took > 80 ? took * 0.3 : 0, every - took));
      };
      const [vw, vh] = [video.videoWidth, video.videoHeight];
      if (document.hidden || !live || !painter || video.readyState < 2 || !vw || (ticks && !fresh)) return next();
      fresh = false;
      const k = Math.min(1, 960 / Math.max(vw, vh));
      const [w, h] = [Math.round(vw * k), Math.round(vh * k)];
      if (picture.width !== w || picture.height !== h) {
        picture.width = w;
        picture.height = h;
      }
      // the outline is laid over the very picture it was found in, so it never trails behind
      pg.drawImage(video, 0, 0, w, h);
      const mask = await cut(picture, user);
      if (gone) return;
      works = !!mask;
      if (!mask) {
        timer = setTimeout(() => void step(), 1000);
        return;
      }
      if (!live || !painter) return next();
      const now = performance.now();
      if (t - last > A_MOMENT) seen = null;
      // (after a long time, or when a phone has been turned, a chair has to be told from them afresh)
      if (t - last > A_WHILE || Math.abs(vw / vh - shaped) > 0.05) {
        afresh(true);
        stay.turn();
      }
      shaped = vw / vh;
      const dt = Math.min(0.3, (t - last) / 1000);
      last = t;
      const found = shapeOf(mask.data, mask.w, mask.h, seen);
      const shape = found && wholeOf(found, whole, w / h);
      const inside = shape ? Math.min(shape.x, 1 - shape.x) / shape.width : -1;
      const look: Look = inside > (stay.there ? WHOLE : TO_SIT) ? "whole" : inside > HALF ? "partly" : "nobody";
      const paint = stay.picture(look, now);
      show();
      if (look !== "nobody") missed = 0;
      else if (++missed > 6) seen = null; // (look for them afresh)
      if (!shape || !paint) return next();
      seen = shape;
      if (inside > 0.5) whole = shape;
      const aspect = w / h;
      const down = shouldersOf(mask.data, mask.w, mask.h, shape);
      if (down !== null && body.current) body.current.dataset.shoulders = (shoulders.step(down, dt) * HEAD).toFixed(0);
      beyond = steadier(beyond, beyondOf(mask.data, mask.w, mask.h, aspect, shape), dt);
      const wide = Math.min(1100, Math.max(230, HEAD / width.step(shape.width, dt)));
      const tall = wide / aspect;
      const cx = across.step(mine ? 1 - shape.x : shape.x, dt);
      const over = Math.max(0, ...beyond.tops.map((t) => (t.hair === null ? 0 : t.rise)));
      const high = top.step(shape.top - over, dt);
      // Everybody's head is about as high as they would be sitting there. Who is high in their picture sinks behind the
      // table; who is low in it is lifted, and goes on below the picture down to the table.
      const natural = TABLE_EDGE + HIDDEN - tall * (1 - high);
      // (someone right at their camera fills it: there is only so much that can be added below, so they sit lower)
      crown.current = Math.max(Math.min(SHORT, Math.max(TALL, natural)), natural - 0.5 * tall);
      const lift = natural - crown.current;
      const below = Math.max(0, lift) / tall;
      painter.paint(picture, w, h, mask, beyond, lightAt(seatOf(get(), user)), { mirror: mine, below, dt });
      const r = painter.room;
      el.style.width = `${wide * (1 + r.left + r.right)}px`;
      el.style.height = `${tall * (1 + r.top + r.bottom)}px`;
      el.style.left = `${-wide * (cx + (mine ? r.right : r.left))}px`;
      el.style.top = `${crown.current - tall * (high + r.top)}px`;
      grasp(lower.current);
      again.current.works(t);
      wake.current();
      if (mine) {
        // your own head moves the view, as it would at a real window; where you rest it is the middle
        const [hx, hy] = [1 - shape.x, shape.top];
        const [x, y] = [(hx - restX.step(hx, dt)) * 5, (hy - restY.step(hy, dt)) * 5].map((v) => Math.max(-1, Math.min(1, v))) as [number, number];
        if (Math.hypot(x - nod.x, y - nod.y) > NOD) nod.until = t + 600;
        if (t < nod.until) [nod.x, nod.y] = [x, y];
        headAt(nod.x, nod.y);
      }
      // (a device that cannot keep up goes on with less detail; getting ready does not count)
      took(performance.now() - t, t);
      next();
    };
    void step();
    return () => {
      gone = true;
      unwatch();
      clearInterval(clock);
      clearTimeout(timer);
      clearTimeout(renew);
      stay.empty();
      show();
      if (ticks) video.cancelVideoFrameCallback(ticket);
      video.srcObject = null;
      forget(user);
      el.removeEventListener("webglcontextlost", lost);
      el.removeEventListener("webglcontextrestored", begin);
      painter?.destroy();
    };
  }, [stream, user, mine, nth]);

  return (
    <div ref={body} className={`seat seat-${user} ${there ? "there" : ""}`} data-seat={user}>
      <canvas key={nth} ref={canvas} />
      {mine && there && <Grip at={grip} held={held} />}
    </div>
  );
});

/** Take hold of yourself and move along the sofa. Shaped like a head and shoulders, so that what is beside you can still be reached. */
function Grip({ at, held }: { at: React.RefObject<HTMLDivElement | null>; held: React.RefObject<boolean> }) {
  const from = useRef<{ x: number; place: number; id: number; last: number } | null>(null);
  /** Let go, wherever that leaves me. */
  const end = () => {
    const f = from.current;
    from.current = null;
    if (f && held.current) moveTo(f.last, true);
    held.current = false;
  };
  const move = (e: React.PointerEvent) => {
    const f = from.current;
    if (!f || f.id !== e.pointerId) return;
    if (!e.buttons) return end(); // (let go where nobody told us, under a menu for example)
    if (!held.current && Math.abs(e.clientX - f.x) > 4) held.current = true;
    f.last = f.place + (e.clientX - f.x) / get().view.zoom;
    if (held.current) moveTo(f.last, false);
  };
  useEffect(() => {
    // a second finger on the glass is about the wall, not about me
    const second = (e: PointerEvent) => from.current && e.pointerId !== from.current.id && end();
    addEventListener("pointerdown", second, true);
    return () => {
      removeEventListener("pointerdown", second, true);
      end();
    };
  }, []);
  return (
    <div
      ref={at}
      className="seat-grip"
      data-ui
      onPointerDown={(e) => {
        const s = get();
        if (e.button !== 0 || !e.isPrimary || !s.me || toPress(e.nativeEvent)) return; // (a lamp in front of me was meant)
        // (words being written are done with first: an empty new note goes away by that)
        if (document.activeElement instanceof HTMLElement && document.activeElement.closest("input, textarea")) document.activeElement.blur();
        select(null);
        const place = seatOf(s, s.me);
        from.current = { x: e.clientX, place, id: e.pointerId, last: place };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
    />
  );
}
