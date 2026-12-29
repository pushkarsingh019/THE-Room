// Films the two of them for a moment, and then takes its time to cut them out: each of them sharp as they were when the
// flash went, and small and moving for the two seconds round it.
import { beyondOf, steadier, type Beyond } from "../lifelike/cut/beyond";
import { cut, forget, unhurried } from "../lifelike/cut/cutter";
import { PersonPainter, type Light, type Outline } from "../lifelike/cut/paint";
import { shapeOf, type Shape } from "../lifelike/cut/person";
import { cellOf, CUT, DOTS, lay, SHEET, toJpeg } from "./figure";
import type { FigureFacts } from "./file";

const N = SHEET.across * SHEET.down;
/** The one that is kept sharp: with a little more before it than after it. */
export const STILL = 11;
/** The moving ones are kept no larger than this while they wait (the longer side, in dots). */
const SMALL = 640;
const LARGE = 1280;

export interface Film {
  frames: HTMLCanvasElement[];
  sharp: HTMLCanvasElement | null;
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const copy = (v: HTMLVideoElement, most: number) => {
  const k = Math.min(1, most / Math.max(v.videoWidth, v.videoHeight));
  const c = document.createElement("canvas");
  c.width = Math.round(v.videoWidth * k);
  c.height = Math.round(v.videoHeight * k);
  const g = c.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  g.drawImage(v, 0, 0, c.width, c.height);
  return c;
};

/** `flash`: when it goes, by performance.now(). */
export async function film(streams: (MediaStream | null)[], flash: number): Promise<Film[]> {
  const videos = await Promise.all(
    streams.map(async (stream) => {
      if (!stream?.getVideoTracks().some((t) => t.readyState === "live")) return null;
      const v = document.createElement("video");
      v.muted = v.playsInline = true;
      v.srcObject = stream;
      await Promise.race([v.play().catch(() => {}), wait(1500)]);
      return v;
    }),
  );
  const films: Film[] = streams.map(() => ({ frames: [], sharp: null }));
  for (let i = 0; i < N; i++) {
    const at = flash + ((i - STILL) * 1000) / SHEET.fps;
    await wait(Math.max(0, at - performance.now()));
    videos.forEach((v, w) => {
      if (!v?.videoWidth || v.readyState < 2) return;
      films[w]!.frames.push(copy(v, SMALL));
      if (i === STILL) films[w]!.sharp = copy(v, LARGE);
    });
  }
  for (const v of videos) if (v) v.srcObject = null;
  return films;
}

export interface Sitter extends FigureFacts {
  still: HTMLCanvasElement;
  sheet: HTMLCanvasElement | null;
}

/** Cut one of them out. Null when there is nobody to be seen, or this device cannot do it. */
export async function sitter(f: Film, who: string, light: Light): Promise<Sitter | null> {
  if (!f.sharp || f.frames.length < 4) return null;
  const name = `kavad-${who}`;
  const free = unhurried();
  let painter: PersonPainter | null = null;
  try {
    // first only where they are, in all of them: what stands behind them gives itself away by never moving
    const masks: (Outline | null)[] = [];
    const shapes: (Shape | null)[] = [];
    let seen: Shape | null = null;
    for (const c of f.frames) {
      const m = await cut(c, name);
      const s: Shape | null = m && shapeOf(m.data, m.w, m.h, seen);
      if (s) seen = s;
      masks.push(m);
      shapes.push(s);
    }
    const n = f.frames.length;
    const still = Math.min(n - 1, STILL);
    // (once more for the sharp one, now that all of that is known)
    const best = await cut(f.sharp, name);
    const head = best && shapeOf(best.data, best.w, best.h, shapes[still] ?? seen);
    if (!best || !head) return null;

    painter = new PersonPainter(document.createElement("canvas"));
    const p = painter;
    /** the same part of every picture, measured by their head as it was at the flash */
    const paint = (c: HTMLCanvasElement, mask: Outline, beyond: Beyond, dt: number) => {
      const wide = head.width * c.width;
      const at = { x: head.x * c.width - (CUT.wide / 2) * wide, y: head.top * c.height - CUT.above * wide, w: CUT.wide * wide, h: CUT.tall * wide };
      const below = Math.min(0.6, Math.max(0, (at.y + at.h) / c.height - 1));
      p.paint(c, c.width, c.height, mask, beyond, light, { mirror: false, below, dt });
      return { ...at, x: at.x + p.room.left * c.width, y: at.y + p.room.top * c.height };
    };
    const sheetOf = (dots: number, across: number, down: number) => {
      const cell = cellOf(dots);
      const c = document.createElement("canvas");
      c.width = cell.w * across;
      c.height = cell.h * down * 2;
      const g = c.getContext("2d")!;
      g.fillRect(0, 0, c.width, c.height);
      return { c, g, cell };
    };
    const one = sheetOf(DOTS.still, 1, 1);
    const at = paint(f.sharp, best, beyondOf(best.data, best.w, best.h, f.sharp.width / f.sharp.height, head), 1);
    lay(one.g, p.canvas, at, { x: 0, y: 0, ...one.cell, under: one.cell.h, head: DOTS.still });

    // and then small, one after another
    const all = sheetOf(DOTS.stir, SHEET.across, SHEET.down);
    let beyond: Beyond | null = null;
    let kept = 0;
    for (let i = 0; i < n; i++) {
      const c = f.frames[i]!;
      const [m, s] = [masks[i] ?? null, shapes[i] ?? null];
      const cell = { x: (i % SHEET.across) * all.cell.w, y: Math.floor(i / SHEET.across) * all.cell.h, ...all.cell, under: all.cell.h * SHEET.down, head: DOTS.stir };
      if (m && s) {
        beyond = steadier(beyond, beyondOf(m.data, m.w, m.h, c.width / c.height, s), 1 / SHEET.fps);
        lay(all.g, p.canvas, paint(c, m, beyond, 1 / SHEET.fps), cell);
        kept++;
      } else if (i) {
        // (a picture that did not work out is the one before it)
        const w = { x: ((i - 1) % SHEET.across) * all.cell.w, y: Math.floor((i - 1) / SHEET.across) * all.cell.h };
        for (const down of [0, cell.under]) all.g.drawImage(all.c, w.x, w.y + down, cell.w, cell.h, cell.x, cell.y + down, cell.w, cell.h);
      }
      if (i % 3 === 2) await wait(0); // (the rest of the room goes on meanwhile)
    }
    const moves = kept > n * 0.7;
    return {
      aspect: CUT.wide / CUT.tall,
      head: { w: 1 / CUT.wide, x: 0.5, top: CUT.above / CUT.tall },
      stir: moves ? { across: SHEET.across, down: SHEET.down, n, fps: SHEET.fps, still } : null,
      still: one.c,
      sheet: moves ? all.c : null,
    };
  } finally {
    free();
    forget(name);
    painter?.destroy();
    for (const c of [...f.frames, f.sharp]) if (c) c.width = 0;
  }
}

export const kept = async (s: Sitter) => ({ still: await toJpeg(s.still, 0.9), stir: s.sheet && (await toJpeg(s.sheet, 0.8)) });
