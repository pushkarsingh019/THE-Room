// How the room's light falls on a piece wherever it stands. The empty room was looked at from many places, once for each
// light (art/empty.py): a tiny picture of what there is all round. Between those places it is mixed, and the piece is
// told how bright it is from each of the twelve ways it knows about. Pure numbers; nothing here draws.
import { turned, type Stand, type V3 } from "../pieces/place";

/** how many rows and columns a tiny picture has */
export const ROWS = 8;
export const COLS = 16;
const PX = ROWS * COLS;

export interface Grid {
  /** across, out from the wall, and up, in metres */
  us: number[];
  vs: number[];
  zs: number[];
  /** place by place (across, then out, then up), light by light, pixel by pixel, red green blue */
  values: Float32Array;
}
export interface Probes {
  lights: number;
  on: Record<string, Grid>;
}

/** Which way each pixel looks, and how much of the whole round it is. */
export const WAYS: { d: V3; much: number }[] = Array.from({ length: PX }, (_, i) => {
  const lon = (((i % COLS) + 0.5) / COLS - 0.5) * 2 * Math.PI;
  const lat = (0.5 - (Math.floor(i / COLS) + 0.5) / ROWS) * Math.PI;
  return { d: [Math.cos(lat) * Math.sin(lon), Math.cos(lat) * Math.cos(lon), Math.sin(lat)], much: Math.cos(lat) };
});

/** The two neighbours of a value in a row of them, and how far along between them it is. */
export function between(row: number[], v: number): [number, number, number] {
  let i = 0;
  while (i < row.length - 2 && row[i + 1]! < v) i++;
  const j = Math.min(i + 1, row.length - 1);
  const t = i === j ? 0 : (v - row[i]!) / (row[j]! - row[i]!);
  return [i, j, Math.min(1, Math.max(0, t))];
}

/** What there is to be seen all round from a place, for every light. */
export function around(p: Probes, on: string, u: number, out: number, up: number): Float32Array {
  const g = p.on[on]!;
  const each = p.lights * PX * 3;
  const res = new Float32Array(each);
  const [a0, a1, a] = between(g.us, u);
  const [b0, b1, b] = between(g.vs, out);
  const [c0, c1, c] = between(g.zs, up);
  for (const [i, wi] of [[a0, 1 - a], [a1, a]] as const)
    for (const [j, wj] of [[b0, 1 - b], [b1, b]] as const)
      for (const [k, wk] of [[c0, 1 - c], [c1, c]] as const) {
        const w = wi * wj * wk;
        if (!w) continue;
        const at = ((k * g.vs.length + j) * g.us.length + i) * each;
        for (let n = 0; n < each; n++) res[n]! += g.values[at + n]! * w;
      }
  return res;
}

/** For a piece standing this way round: how much each pixel counts for each of its lobes. Each lobe's add up to 1. */
export function weights(lobes: V3[], sharp: number, s: Stand): Float32Array {
  const inWorld = lobes.map((l) => turned(s, l));
  const out = inWorld[0]!;
  const w = new Float32Array(lobes.length * PX);
  WAYS.forEach(({ d, much }, i) => {
    // (nothing comes through what it stands on; the light that comes back up from that is counted apart)
    if (d[0] * out[0] + d[1] * out[1] + d[2] * out[2] <= 0) return;
    const e = inWorld.map((l) => Math.exp(sharp * (d[0] * l[0] + d[1] * l[1] + d[2] * l[2] - 1)));
    const all = e.reduce((x, y) => x + y, 0);
    e.forEach((v, k) => (w[k * PX + i] = (v / all) * much));
  });
  for (let k = 0; k < lobes.length; k++) {
    let sum = 0;
    for (let i = 0; i < PX; i++) sum += w[k * PX + i]!;
    for (let i = 0; i < PX; i++) w[k * PX + i]! /= sum || 1;
  }
  return w;
}

/** How bright it is from each lobe's way, for every light: light, lobe, red green blue. */
export function onLobes(all: Float32Array, lights: number, w: Float32Array): Float32Array {
  const lobes = w.length / PX;
  const res = new Float32Array(lights * lobes * 3);
  for (let l = 0; l < lights; l++)
    for (let k = 0; k < lobes; k++) {
      let [r, g, b] = [0, 0, 0];
      for (let i = 0; i < PX; i++) {
        const m = w[k * PX + i]!;
        if (!m) continue;
        const at = (l * PX + i) * 3;
        r += all[at]! * m;
        g += all[at + 1]! * m;
        b += all[at + 2]! * m;
      }
      res.set([r, g, b], (l * lobes + k) * 3);
    }
  return res;
}

/** The light there is right now: every light at its colour and strength, added up. Lobe by lobe, red green blue. */
export function mixed(perLight: Float32Array, strengths: V3[], into: Float32Array, at = 0) {
  const n = perLight.length / strengths.length;
  for (let i = 0; i < n; i++) {
    let v = 0;
    for (let l = 0; l < strengths.length; l++) v += perLight[l * n + i]! * strengths[l]![i % 3]!;
    into[at + i] = v;
  }
}

/** How near a lamp is to each of the places whose light, once it had landed, was rendered. They add up to 1. */
export function lampShares(bounce: { table: [number[], number[]]; wall: [number[], number[]] }, on: string, u: number, v: number): number[] {
  const n = { table: bounce.table[0].length * bounce.table[1].length, wall: bounce.wall[0].length * bounce.wall[1].length };
  const res = new Array<number>(n.table + n.wall).fill(0);
  const [us, vs] = on === "wall" ? bounce.wall : bounce.table;
  const first = on === "wall" ? n.table : 0;
  const [i0, i1, i] = between(us, u);
  const [j0, j1, j] = between(vs, v);
  res[first + j0 * us.length + i0]! += (1 - i) * (1 - j);
  res[first + j0 * us.length + i1]! += i * (1 - j);
  res[first + j1 * us.length + i0]! += (1 - i) * j;
  res[first + j1 * us.length + i1]! += i * j;
  return res;
}

/** How much each lobe gives to something flat that lies on what the piece stands on. Together they are 1. */
export function onFlat(lobes: V3[], sharp: number): number[] {
  const out = lobes[0]!;
  const sum = lobes.map(() => 0);
  const n = 64;
  // round about "out", in two directions square to it
  const s: V3 = Math.abs(out[2]) > 0.5 ? [1, 0, 0] : [0, 0, 1];
  const t: V3 = [out[1] * s[2] - out[2] * s[1], out[2] * s[0] - out[0] * s[2], out[0] * s[1] - out[1] * s[0]];
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n * 2; j++) {
      const up = Math.sqrt((i + 0.5) / n); // (as many looks as there is light to be had that way)
      const flat = Math.sqrt(1 - up * up);
      const a = ((j + 0.5) / (n * 2)) * 2 * Math.PI;
      const d = [0, 1, 2].map((c) => out[c]! * up + (s[c]! * Math.cos(a) + t[c]! * Math.sin(a)) * flat);
      const e = lobes.map((l) => Math.exp(sharp * (d[0]! * l[0] + d[1]! * l[1] + d[2]! * l[2] - 1)));
      const all = e.reduce((x, y) => x + y, 0);
      e.forEach((v, k) => (sum[k]! += v / all));
    }
  return sum.map((v) => v / (n * n * 2));
}
