// The thread the marigold blanket falls in. (Built into a file of its own, cloth.js: see scripts/build.ts.)
import { NX, NY, POINTS } from "../../../shared/throw";
import { Cloth, dropped, TICK } from "./cloth";
import { found, solid, World, type Body, type Heights, type Thing } from "./world";

export type Told =
  | { do: "solid"; kind: string; heights: Heights }
  | { do: "world"; things: Thing[]; bodies: Body[]; wake: boolean }
  | { do: "put"; run: number; at: Float32Array; size: number; wake: boolean }
  | { do: "drop"; run: number; on: "sofa" | "table" | "hand"; u: number; v: number; z: number; size: number }
  | { do: "hold"; at: [number, number, number, number] | null }
  | { do: "shove"; by: [number, number, number] }
  | { do: "size"; size: number }
  | { do: "calm"; calm: boolean };
export interface Says {
  run: number;
  at: Float32Array;
  /** for both faces of each point: how much it sees past the things round it, 0 to 1 */
  open: Float32Array | null;
  still: boolean;
}

const world = new World();
const cloth = new Cloth(world);
let run = 0;
let there = false;
let calm = false;
let bodies: Body[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;
let last = 0;
let ticks = 0;

/** Things and people that are close by keep the light of the room from it. */
function open(): Float32Array {
  const res = new Float32Array(POINTS * 2);
  const p = cloth.at;
  for (let j = 0, i = 0; j < NY; j++)
    for (let x = 0; x < NX; x++, i++) {
      const a = (x < NX - 1 ? i + 1 : i) * 3;
      const b = (x > 0 ? i - 1 : i) * 3;
      const c = (j < NY - 1 ? i + NX : i) * 3;
      const d = (j > 0 ? i - NX : i) * 3;
      const [ux, uy, uz] = [p[a]! - p[b]!, p[a + 1]! - p[b + 1]!, p[a + 2]! - p[b + 2]!];
      const [vx, vy, vz] = [p[c]! - p[d]!, p[c + 1]! - p[d + 1]!, p[c + 2]! - p[d + 2]!];
      let [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      const n = Math.hypot(nx, ny, nz) || 1;
      nx /= n;
      ny /= n;
      nz /= n;
      for (let side = 0; side < 2; side++) {
        const s = side ? -1 : 1;
        let shut = 0;
        for (const [h, w] of LOOK) {
          const near = world.at(p[i * 3]! + nx * h * s, p[i * 3 + 1]! + ny * h * s, p[i * 3 + 2]! + nz * h * s, h) ? found.far : h;
          shut += (1 - Math.max(0, near) / h) * w;
        }
        res[i * 2 + side] = Math.max(0, 1 - shut);
      }
    }
  return res;
}
const LOOK = [[0.025, 0.4], [0.07, 0.3], [0.16, 0.25]] as const;

function say() {
  const o = cloth.still || ticks % 4 === 0 ? open() : null;
  const at = cloth.at.slice();
  (postMessage as any)({ run, at, open: o, still: cloth.still } satisfies Says, [at.buffer, ...(o ? [o.buffer] : [])]);
}

/** Whoever sits down is not there all at once, or they would be shot through it. True while that is going on. */
function people(): boolean {
  let busy = false;
  const now = bodies.map((b, i): Body => {
    const was = world.bodies[i];
    const near = was && Math.abs(was.x - b.x) < 0.25;
    const go = (a: number, z: number, most: number) => (Math.abs(z - a) <= most ? z : ((busy = true), a + Math.sign(z - a) * most));
    if (!near) return { ...b, here: b.here ? go(0, b.here, TICK / 0.5) : 0 };
    return { x: go(was.x, b.x, TICK * 0.8), top: go(was.top, b.top, TICK * 0.6), sh: b.sh, here: go(was.here, b.here, TICK / 0.5) };
  });
  world.setBodies(now);
  return busy;
}

function tick() {
  if (people()) cloth.wake();
  cloth.on();
  ticks++;
}
function go() {
  timer = undefined;
  if (!there) return;
  if (calm) {
    // (for whoever wants nothing to move: how it ends up, at once)
    for (let i = 0; i < 420 && !cloth.still; i++) tick();
    return say();
  }
  // As fast as the clock, where that can be done. Where it cannot it falls a little slower, but never in jumps.
  const t = performance.now();
  const due = Math.min(2, Math.floor((t - last) / 1000 / TICK));
  if (due > 0) {
    last = due === 2 ? t : last + TICK * 1000;
    for (let i = 0; i < due && !cloth.still; i++) tick();
    say();
  }
  if (!cloth.still) timer = setTimeout(go, Math.max(0, last + TICK * 1000 - performance.now()));
}
function start() {
  if (!there || timer !== undefined) return;
  last = performance.now() - TICK * 1000;
  timer = setTimeout(go, 0);
}

onmessage = ({ data }: MessageEvent<Told>) => {
  switch (data.do) {
    case "solid":
      world.solids.set(data.kind, solid(data.heights));
      world.setThings(world.things);
      break;
    case "world":
      world.setThings(data.things);
      bodies = data.bodies;
      if (data.wake && there) cloth.wake();
      break;
    case "put":
      run = data.run;
      cloth.hold(null);
      cloth.size = data.size;
      cloth.put(data.at);
      cloth.still = !data.wake && !cloth.flies;
      there = true;
      if (cloth.still) return say();
      break;
    case "drop":
      run = data.run;
      cloth.hold(null);
      cloth.size = data.size;
      cloth.put(dropped(data.on, data.u, data.v, data.z, data.size));
      there = true;
      break;
    case "hold":
      if (data.at) cloth.hold(...data.at);
      else cloth.hold(null);
      break;
    case "shove":
      cloth.shove(...data.by);
      break;
    case "size":
      cloth.size = data.size;
      cloth.wake();
      break;
    case "calm":
      calm = data.calm;
      return;
  }
  if (!cloth.still) start();
};
