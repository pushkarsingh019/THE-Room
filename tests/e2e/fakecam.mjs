// A soft pretend camera, for whoever takes pictures of the room or films it: a drawn person who sways a little, so that a
// "face" looks like someone is there and not like Chrome's green test pattern.
import { openSync, writeSync, closeSync } from "node:fs";

const W = 640;
const H = 480;

/** Write a short .y4m clip. `p` picks the colours: wall, lamp, skin, hair, top, long (hair below the chin). */
export function drawCamera(path, p, frames = 24) {
  const fd = openSync(path, "w");
  writeSync(fd, `YUV4MPEG2 W${W} H${H} F12:1 Ip A1:1 C420jpeg\n`);
  const rgb = new Uint8Array(W * H * 3);
  const Y = new Uint8Array(W * H);
  const U = new Uint8Array((W * H) / 4);
  const V = new Uint8Array((W * H) / 4);
  const inside = (x, y, cx, cy, rx, ry) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
  for (let f = 0; f < frames; f++) {
    const sway = Math.sin((f / frames) * Math.PI * 2) * 7;
    const nod = Math.cos((f / frames) * Math.PI * 2) * 3;
    const cx = 320 + sway;
    const cy = 215 + nod;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        // the wall behind them, with a lamp's glow in one corner
        const lamp = Math.max(0, 1 - Math.hypot(x - p.lampX, y - 90) / 420);
        let c = [0, 1, 2].map((i) => p.wall[i] * (0.78 + 0.22 * (1 - y / H)) + (p.lamp[i] - p.wall[i]) * lamp * 0.75);
        const soft = (d, col, edge = 0.06) => {
          if (d < 1 + edge) {
            const a = Math.min(1, (1 + edge - d) / (edge * 2));
            c = c.map((v, i) => v + (col[i] - v) * a);
          }
        };
        if (p.long) soft(inside(x, y, cx, cy + 40, 118, 170), p.hair);
        soft(inside(x, y, cx + sway * 0.4, 560, 250, 190), p.top); // shoulders
        soft(inside(x, y, cx, cy + 112, 40, 60), p.skin.map((v) => v * 0.9)); // neck
        soft(inside(x, y, cx, cy, 86, 108), p.skin); // face
        // hair over the top of the head
        const hd = inside(x, y, cx, cy - 34, 98, 96);
        if (y < cy - 18 + ((x - cx) / 86) ** 2 * 30 * (p.long ? 1 : -0.4) - (p.long ? 0 : 6)) soft(hd, p.hair);
        // eyes, a little smile, a touch of colour in the cheeks
        soft(inside(x, y, cx - 31, cy + 4, 8, 10), [52, 38, 36], 0.3);
        soft(inside(x, y, cx + 31, cy + 4, 8, 10), [52, 38, 36], 0.3);
        const cheek = Math.min(inside(x, y, cx - 48, cy + 36, 19, 13), inside(x, y, cx + 48, cy + 36, 19, 13));
        if (cheek < 1) c = c.map((v, i) => v + ([236, 138, 128][i] - v) * 0.4 * (1 - cheek));
        const sm = Math.abs(Math.hypot(x - cx, y - (cy + 22)) - 34);
        if (sm < 3.2 && y > cy + 43) c = c.map((v, i) => v + ([150, 74, 70][i] - v) * 0.9);
        const o = (y * W + x) * 3;
        rgb[o] = c[0];
        rgb[o + 1] = c[1];
        rgb[o + 2] = c[2];
      }
    }
    for (let i = 0; i < W * H; i++) Y[i] = 0.299 * rgb[i * 3] + 0.587 * rgb[i * 3 + 1] + 0.114 * rgb[i * 3 + 2];
    for (let y = 0; y < H; y += 2) {
      for (let x = 0; x < W; x += 2) {
        const o = (y * W + x) * 3;
        const [r, g, b] = [rgb[o], rgb[o + 1], rgb[o + 2]];
        const j = (y / 2) * (W / 2) + x / 2;
        U[j] = Math.max(0, Math.min(255, -0.169 * r - 0.331 * g + 0.5 * b + 128));
        V[j] = Math.max(0, Math.min(255, 0.5 * r - 0.419 * g - 0.081 * b + 128));
      }
    }
    writeSync(fd, "FRAME\n");
    writeSync(fd, Y);
    writeSync(fd, U);
    writeSync(fd, V);
  }
  closeSync(fd);
  return path;
}

export const ANA = { wall: [214, 186, 160], lamp: [255, 226, 170], lampX: 560, skin: [236, 190, 160], hair: [78, 50, 44], top: [196, 104, 86], long: true };
export const BEN = { wall: [112, 122, 150], lamp: [240, 214, 170], lampX: 70, skin: [214, 164, 130], hair: [44, 38, 44], top: [84, 108, 124], long: false };
