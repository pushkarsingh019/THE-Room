// The room, small, for the innermost place. The room itself is painted by its own painter, once more, with everything in
// it gathered toward the middle, so that it all fits behind the two of them. What hangs on the wall is part of the page and
// not of that picture, so it is drawn here, from the same pictures of paper, tape and wood as on the page.
import type { Obj, UserId } from "../../shared/doc";
import { EYE_Y, EYE_Z, UNITS, VIEW } from "../../shared/camera";
import type { PieceProps } from "../../shared/pieces";
import { hueOf } from "../lifelike/look";
import { LIGHT } from "../lifelike/paint";
import { darkness, skyPicture } from "../lifelike/skies-now";
import { furniture } from "../lifelike/Backdrop";
import { skyFor } from "../sky";
import { DOTS, stickerArt } from "../stickers";
import { get, now } from "../store";
import { AREA, drawString } from "../wall/cable";
import { cutOut } from "../wall/cut-out";
import { hang as hangString } from "../wall/hang";
import { pic } from "../wall/pic";
import { hang, outline } from "../wall/sheet";
import { boxOf } from "./kept";

/** What of the room is in it, in room units, once everything is gathered; as wide against its height as the opening is. */
export const SHOT = { x: 300, y: 114, w: 1000, h: (1000 * 1040) / 1160 };
/** Where the table begins. */
const TABLE = 800;
export const EDGE = 1 - (TABLE - SHOT.y) / SHOT.h;
/** How it is gathered: nearer to the middle, a little smaller, and lower, under the arch. */
const IN = 0.64;
const SMALL = 0.74;
const DOWN = 206;
const X = (x: number) => 800 + (x - 800) * IN;
const Y = (y: number) => DOWN + y * SMALL;

function gather(p: PieceProps): PieceProps {
  if (p.on === "table") return { ...p, u: p.u * 0.66 };
  // (what lies on the sofa would be behind the two of them: it moves aside)
  if (p.on === "sofa") return { ...p, u: Math.sign(p.u || 1) * Math.min(0.78, Math.max(0.62, Math.abs(p.u) * 0.7)), size: p.size * 0.9 };
  const y = Y(EYE_Y + (EYE_Z - p.v) * UNITS);
  return { ...p, u: p.u * IN, v: EYE_Z - (y - EYE_Y) / UNITS, size: p.size * SMALL };
}
const box = (o: Obj): Obj => ({ ...o, x: X(o.x + o.w / 2) - (o.w * SMALL) / 2, y: Y(o.y), w: o.w * SMALL, h: o.h * SMALL });

const picture = async (src: string) => {
  const i = new Image();
  i.src = src;
  try {
    await i.decode();
    return i;
  } catch {
    return null;
  }
};
type Pics = Map<string, HTMLImageElement | HTMLCanvasElement | null>;
const PAPER = ["one", "both", "foot", "print"].map((k) => `paper/bend-${k}`);
const NAMES = [...PAPER, "paper/grain", "paper/tooth", "paper/pin", "paper/tape-0", "paper/tape-1", "paper/tape-2", "window/frame", "lamps/cable", "lamps/hook", "lamps/unlit", "lamps/lit"];

/** Fetch what will be needed, before anybody poses. */
export async function readyRoom(): Promise<Pics> {
  const pics: Pics = new Map();
  const objects = Object.values(get().doc?.objects ?? {}).filter((o) => !o.boxed);
  await Promise.all([
    ...NAMES.map(async (n) => pics.set(n, await picture(pic(n)))),
    ...objects.filter((o) => o.type === "photo").map(async (o) => pics.set(o.id, (o.props.kavad && (await boxOf(String(o.props.asset)))) || (await picture(`/assets/${o.props.asset}`)))),
    ...objects
      .filter((o) => o.type === "sticker")
      .map(async (o) => {
        const art = stickerArt(String(o.props.kind));
        pics.set(o.id, await picture("pin" in art ? pic(`stickers/${art.pin}`) : (await cutOut(art.emoji, DOTS.wall)).url));
      }),
  ]);
  return pics;
}

/** A picture in nine parts, of which the corners keep their size. */
function nine(g: CanvasRenderingContext2D, i: HTMLImageElement | HTMLCanvasElement, cut: readonly [number, number, number, number], wide: readonly [number, number, number, number], x: number, y: number, w: number, h: number, middle = true) {
  const sx = [0, cut[3], i.width - cut[1], i.width];
  const sy = [0, cut[0], i.height - cut[2], i.height];
  const dx = [x, x + wide[3], x + w - wide[1], x + w];
  const dy = [y, y + wide[0], y + h - wide[2], y + h];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    if (r === 1 && c === 1 && !middle) continue;
    const [sw, sh, dw, dh] = [sx[c + 1]! - sx[c]!, sy[r + 1]! - sy[r]!, dx[c + 1]! - dx[c]!, dy[r + 1]! - dy[r]!];
    if (sw > 0 && sh > 0 && dw > 0 && dh > 0) g.drawImage(i, sx[c]!, sy[r]!, sw, sh, dx[c]!, dy[r]!, dw + 0.4, dh + 0.4);
  }
}

function tiled(g: CanvasRenderingContext2D, i: HTMLImageElement | HTMLCanvasElement | null | undefined, w: number, h: number, size: number) {
  if (i) for (let y = 0; y < h; y += size) for (let x = 0; x < w; x += size) g.drawImage(i, x, y, size, size);
}

/** Words as a hand writes them into so much space. */
function words(g: CanvasRenderingContext2D, text: string, w: number, h: number, size: number) {
  g.font = `600 ${size}px "Caveat Variable", cursive`;
  g.textBaseline = "alphabetic";
  let y = size * 0.86;
  for (const line of text.split("\n")) {
    let now_ = "";
    for (const word of line.split(/(?<=\s)/)) {
      if (now_ && g.measureText(now_ + word.trimEnd()).width > w) {
        if (y > h) return;
        g.fillText(now_, 0, y);
        y += size * 1.12;
        now_ = "";
      }
      now_ += word;
    }
    if (y > h) return;
    g.fillText(now_, 0, y);
    y += size * 1.12;
  }
}
/** (the same sum as in wall/Paper.tsx) */
function noteSize(o: Obj): number {
  const text = String(o.props.text);
  const area = (o.w - 36) * (o.h - 36);
  return Math.round(Math.max(17, Math.min(46, Math.sqrt(area / (Math.max(14, text.length) * 0.62 + text.split("\n").length * 6)))));
}

/** One thing on the wall, its upper left corner at 0, 0. */
function thing(g: CanvasRenderingContext2D, o: Obj, pics: Pics) {
  const { w, h } = o;
  const box = o.props.kavad && pics.get(o.id);
  if (box && !(box instanceof HTMLImageElement)) return g.drawImage(box, 0, 0, w, h); // (one kavad hangs in another)
  if (o.type === "note" || o.type === "photo") {
    const how = hang(o);
    g.save();
    g.clip(new Path2D(outline(o)));
    if (o.type === "note") {
      g.fillStyle = hueOf(`paper${o.props.paper}`);
      g.fillRect(0, 0, w, h);
      g.globalCompositeOperation = "multiply";
      tiled(g, pics.get("paper/grain"), w, h, 192);
      g.globalCompositeOperation = "source-over";
      g.save();
      g.translate(18, 26);
      g.rotate((how.tilt * Math.PI) / 180);
      g.fillStyle = "#2b2432";
      words(g, String(o.props.text), w - 28, h - 40, noteSize(o));
      g.restore();
    } else {
      g.fillStyle = "#fbf9f4";
      g.fillRect(0, 0, w, h);
      const i = pics.get(o.id);
      if (i) {
        const [iw, ih] = [w - 22, h - 22];
        const k = Math.max(iw / i.width, ih / i.height);
        g.drawImage(i, (i.width - iw / k) / 2, (i.height - ih / k) / 2, iw / k, ih / k, 11, 11, iw, ih);
      }
    }
    const bend = pics.get(`paper/bend-${how.shape}`);
    if (bend) {
      if (how.flip) g.transform(-1, 0, 0, 1, w, 0);
      nine(g, bend, [40, 110, 110, 110], [40 * how.f, 110 * how.f, 110 * how.f, 110 * how.f], 0, 0, w, h);
    }
    g.restore();
    const [tape, tack] = [pics.get(`paper/tape-${how.tape}`), pics.get("paper/pin")];
    if (how.by === "tape" && tape) g.drawImage(tape, w / 2 - 54 + how.at, -20, 108, 40);
    else if (tack) g.drawImage(tack, w / 2 - 9 + how.at, 4, 18, (18 * tack.height) / tack.width);
    return;
  }
  if (o.type === "sticker") {
    const i = pics.get(o.id);
    const s = Math.min(w, h);
    if (i) g.drawImage(i, (w - s) / 2, (h - s) / 2, s, s);
    return;
  }
  if (o.type === "activity") board(g, o);
}

/** What the boards show belongs to frames of their own that nobody can look into. The gist of each is known, though. */
function board(g: CanvasRenderingContext2D, o: Obj) {
  const { w, h } = o;
  const what = String(o.props.activity);
  const s = o.props.state ?? {};
  const wood = what === "chess" ? "#6b4326" : what === "video" || what === "window" ? "#1b1714" : "#b98a58";
  const edge = Math.min(w, h) * (what === "map" ? 0.02 : 0.03);
  g.fillStyle = wood;
  g.beginPath();
  g.roundRect(0, 0, w, h, 5);
  g.fill();
  g.save();
  g.beginPath();
  g.rect(edge, edge, w - edge * 2, h - edge * 2);
  g.clip();
  if (what === "video" || what === "window") {
    const c = g.createLinearGradient(0, 0, w, h);
    c.addColorStop(0, "#2c3646");
    c.addColorStop(0.5, "#5d6f86");
    c.addColorStop(1, "#1d222c");
    g.fillStyle = c;
    g.fillRect(0, 0, w, h);
  } else if (what === "chess") {
    const c = (Math.min(w, h) - edge * 2) / 8;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      g.fillStyle = (x + y) % 2 ? "#9a6a3f" : "#ecd9b4";
      g.fillRect(edge + x * c, edge + y * c, c + 0.5, c + 0.5);
      if (y === 0 || y === 1 || y === 6 || y === 7) {
        g.fillStyle = y < 2 ? "#33211a" : "#fbf3df";
        g.beginPath();
        g.arc(edge + (x + 0.5) * c, edge + (y + 0.5) * c, c * (y === 0 || y === 7 ? 0.34 : 0.25), 0, 7);
        g.fill();
      }
    }
  } else if (what === "map") {
    g.fillStyle = "#efe6cf";
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#b9d4d6";
    g.beginPath();
    g.moveTo(0, h * 0.7);
    g.bezierCurveTo(w * 0.3, h * 0.5, w * 0.4, h * 0.95, w * 0.7, h * 0.72);
    g.bezierCurveTo(w * 0.85, h * 0.6, w * 0.9, h * 0.7, w, h * 0.62);
    g.lineTo(w, h);
    g.lineTo(0, h);
    g.fill();
    g.strokeStyle = "#d8a85c";
    g.lineWidth = 3;
    for (const t of [0.2, 0.45, 0.7]) {
      g.beginPath();
      g.moveTo(w * t, 0);
      g.quadraticCurveTo(w * (t + 0.15), h * 0.4, w * (t - 0.08), h);
      g.stroke();
    }
  } else {
    g.fillStyle = "#fbf8f0";
    g.fillRect(0, 0, w, h);
    if (what === "draw") drawing(g, s, w, h);
    else {
      g.strokeStyle = "rgb(60 50 40 / .35)";
      g.lineWidth = 2;
      for (let y = h * 0.16, i = 0; y < h * 0.8; y += 22, i++) {
        g.beginPath();
        g.moveTo(w * 0.1, y);
        g.lineTo(w * (0.6 + ((i * 7) % 5) * 0.07), y);
        g.stroke();
      }
    }
  }
  g.restore();
}

/** What the two of them drew on the drawing board (activities/draw/board.ts says how it is kept). */
function drawing(g: CanvasRenderingContext2D, state: Record<string, any>, w: number, h: number) {
  g.save();
  g.scale(w / 640, h / 420);
  g.lineCap = g.lineJoin = "round";
  const shapes = Object.entries(state).filter(([k, e]) => k.startsWith("e:") && e && !e.isDeleted).map(([, e]) => e);
  for (const e of shapes.sort((p, q) => ((p.index ?? "") < (q.index ?? "") ? -1 : 1))) {
    if (![e.x, e.y].every(Number.isFinite)) continue;
    g.save();
    g.translate(e.x + (e.width || 0) / 2, e.y + (e.height || 0) / 2);
    g.rotate(e.angle || 0);
    g.translate(-(e.width || 0) / 2, -(e.height || 0) / 2);
    g.strokeStyle = g.fillStyle = e.strokeColor ?? "#2a2320";
    g.globalAlpha = (e.opacity ?? 100) / 100;
    g.lineWidth = (e.strokeWidth ?? 2) * (e.type === "freedraw" ? 2.6 : 1.4);
    const p = new Path2D();
    if (Array.isArray(e.points)) e.points.forEach(([x, y]: [number, number], i: number) => (i ? p.lineTo(x, y) : p.moveTo(x, y)));
    else if (e.type === "ellipse") p.ellipse(e.width / 2, e.height / 2, Math.abs(e.width / 2), Math.abs(e.height / 2), 0, 0, 7);
    else if (e.type === "rectangle") p.rect(0, 0, e.width, e.height);
    else if (e.type === "diamond") p.addPath(new Path2D(`M${e.width / 2} 0L${e.width} ${e.height / 2}L${e.width / 2} ${e.height}L0 ${e.height / 2}Z`));
    if (e.type === "text") {
      g.font = `${e.fontSize ?? 20}px "Caveat Variable", cursive`;
      g.textBaseline = "top";
      String(e.text ?? "").split("\n").forEach((t, i) => g.fillText(t, 0, i * (e.fontSize ?? 20) * 1.25));
    } else g.stroke(p);
    g.restore();
  }
  g.restore();
}

/** The room behind the two of them, and the table before them. Null when this browser cannot paint the room. */
export function shootRoom(pics: Pics, width = 1160): { wall: HTMLCanvasElement; front: HTMLCanvasElement } | null {
  const s = get();
  const runner = furniture();
  if (!s.doc || !runner) return null;
  const k = width / SHOT.w;
  const small = runner.small({ ...SHOT, k }, gather, box);
  if (!small) return null;
  const { wall, front, light } = small;
  const g = wall.getContext("2d")!;
  const units = (g: CanvasRenderingContext2D) => g.setTransform(k, 0, 0, k, -SHOT.x * k, -SHOT.y * k);
  const [w, h] = [wall.width, wall.height];

  // ---- what hangs there, on a sheet of its own, so that the light of the wall can be laid over all of it
  const hung = Object.assign(document.createElement("canvas"), { width: w, height: h });
  const c = hung.getContext("2d")!;
  c.imageSmoothingQuality = "high";
  const objects = Object.values(s.doc.objects)
    .filter((o) => !o.boxed && o.type !== "piece")
    .sort((p, q) => p.z - q.z);
  const place = (g: CanvasRenderingContext2D, o: Obj) => {
    units(g);
    g.translate(X(o.x + o.w / 2), Y(o.y + o.h / 2));
    g.rotate((o.rot * Math.PI) / 180);
    g.scale(SMALL, SMALL);
    g.translate(-o.w / 2, -o.h / 2);
  };
  const t = now();
  const dark = darkness(skyFor(t, s.people?.a.tz), skyFor(t, s.people?.b.tz));
  const glass: Obj[] = [];
  for (const o of objects) {
    place(c, o);
    if (o.type === "tile") {
      const f = pics.get("window/frame");
      c.fillStyle = "#e9e4da";
      c.fillRect(-28, -28, o.w + 56, o.h + 68);
      if (f) nine(c, f, [192, 192, 228, 192], [64, 64, 76, 64], -28, -28, o.w + 56, o.h + 68, false);
      glass.push(o);
    } else thing(c, o, pics);
  }
  const lamps = hangString(s.doc.together);
  const [cable, hook] = [pics.get("lamps/cable"), pics.get("lamps/hook")] as (HTMLImageElement | null)[];
  const string = (g: CanvasRenderingContext2D, x: number, y: number) => g.setTransform(k * SMALL, 0, 0, k * SMALL, (X(x) - SHOT.x) * k, (Y(y) - SHOT.y) * k);
  const each = (g: CanvasRenderingContext2D, i: HTMLImageElement | HTMLCanvasElement | null | undefined) => {
    if (!i) return;
    for (const l of lamps.lamps) {
      string(g, l.x, l.y + l.lead);
      g.rotate((l.turn * Math.PI) / 180);
      g.scale(l.size, l.size);
      const cw = i.width / 4;
      g.drawImage(i, l.kind * cw, 0, cw, i.height, -14, -6, 28, 47);
    }
  };
  if (lamps.lamps.length && cable && hook) {
    const line = document.createElement("canvas");
    drawString(line, lamps, 1.5, cable, hook);
    units(c);
    c.drawImage(line, X(AREA.x), Y(AREA.y), (line.width / 1.5) * IN, (line.height / 1.5) * SMALL);
    each(c, pics.get("lamps/unlit"));
  }
  // the light on the wall where it hangs now
  const own = Object.assign(document.createElement("canvas"), { width: w, height: h });
  own.getContext("2d")!.drawImage(hung, 0, 0);
  c.resetTransform();
  c.globalCompositeOperation = "multiply";
  c.drawImage(light, (SHOT.x - VIEW[0]) / LIGHT.unit, (SHOT.y - VIEW[2]) / LIGHT.unit, SHOT.w / LIGHT.unit, SHOT.h / LIGHT.unit, 0, 0, w, h);
  c.globalCompositeOperation = "destination-in";
  c.drawImage(own, 0, 0);
  c.globalCompositeOperation = "source-over";
  // the sky in each window, but for what hangs over that window
  for (const o of glass) {
    const sky = Object.assign(document.createElement("canvas"), { width: w, height: h });
    const over = Object.assign(document.createElement("canvas"), { width: w, height: h });
    const [sg, og] = [sky.getContext("2d")!, over.getContext("2d")!];
    place(sg, o);
    sg.drawImage(skyPicture(o.props.user as UserId), 0, 0, o.w, o.h);
    const shade = sg.createLinearGradient(0, 0, 0, 42);
    shade.addColorStop(0, "rgb(12 8 6 / .6)");
    shade.addColorStop(0.35, "rgb(12 8 6 / .2)");
    shade.addColorStop(1, "rgb(12 8 6 / 0)");
    sg.fillStyle = shade;
    sg.fillRect(0, 0, o.w, 42);
    for (const p of objects.slice(objects.indexOf(o) + 1)) {
      place(og, p);
      if (p.type === "tile") og.fillRect(-28, -28, p.w + 56, p.h + 68);
      else thing(og, p, pics);
    }
    sg.resetTransform();
    sg.globalCompositeOperation = "destination-out";
    sg.drawImage(over, 0, 0);
    c.resetTransform();
    c.drawImage(sky, 0, 0);
    sky.width = over.width = 0;
  }
  // and its shadow on the wall
  g.save();
  g.shadowColor = `rgb(38 22 9 / ${0.42 - 0.18 * dark})`;
  g.shadowBlur = 9 * k;
  g.shadowOffsetY = 6 * k;
  g.drawImage(hung, 0, 0);
  g.restore();
  // the lamps, lit
  if (lamps.lamps.length) {
    const lit = Math.min(1, 0.25 + dark * 1.6);
    g.save();
    g.globalCompositeOperation = "screen";
    for (const l of lamps.lamps) {
      string(g, l.x, l.y + l.lead + 24 * l.size);
      const r = 80 * l.size ** 0.6;
      const bloom = g.createRadialGradient(0, 0, 0, 0, 0, r);
      bloom.addColorStop(0, `rgb(255 196 110 / ${0.55 * lit})`);
      bloom.addColorStop(0.25, `rgb(255 170 80 / ${0.2 * lit})`);
      bloom.addColorStop(1, "rgb(255 150 60 / 0)");
      g.fillStyle = bloom;
      g.fillRect(-r, -r, r * 2, r * 2);
    }
    g.restore();
    g.globalAlpha = lit;
    each(g, pics.get("lamps/lit"));
    g.globalAlpha = 1;
  }
  hung.width = own.width = 0;

  // ---- the table with what stands on it: its far edge is straight, and what is higher than that is see-through already
  const f = document.createElement("canvas");
  f.width = w;
  f.height = h;
  const fg = f.getContext("2d")!;
  const y = Math.round((TABLE - SHOT.y) * k);
  fg.drawImage(wall, 0, y, w, h - y, 0, y, w, h - y);
  fg.drawImage(front, 0, 0, w, h);
  g.resetTransform();
  return { wall, front: f };
}
