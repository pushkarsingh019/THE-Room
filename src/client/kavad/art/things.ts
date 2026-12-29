// The things in the room, as somebody in Bassi would paint them. Each stands on y = 0 with its middle at x = 0, and is
// about 110 high at most.
import { INK, path, type Brush, type Hue } from "./brush";
import { flower, leaf, lotus, marigold } from "./motifs";

type Painted = (b: Brush, hue: Hue) => void;
const L = 2.6;

const pot = (b: Brush, w = 26, h = 34, hue: Hue = "#c2612c") => {
  b.fill(`M${-w}-${h}H${w}L${w * 0.7} 0H${-w * 0.7}Z`, hue, { line: L });
  b.fill(`M${-w - 4}-${h + 8}H${w + 4}V-${h}H${-w - 4}Z`, INK.yellow, { line: L, gold: 0.7 });
  b.dots(-w * 0.62, -h * 0.5, w * 0.62, -h * 0.5, 9, 2.2);
};
const glow = (b: Brush, x: number, y: number, s: number) => {
  for (let i = 0; i < 12; i++) b.at(x, y, 1, (i / 12) * Math.PI * 2, () => b.line(`M0-${s}V-${s * (i % 2 ? 1.5 : 1.3)}`, INK.yellow, 3, { gold: 0.8 }));
};
const flame = (b: Brush, x: number, y: number, s = 1) =>
  b.at(x, y, s, 0, () => {
    b.fill("M0 4C-11 2-10-10 0-26C10-10 11 2 0 4Z", INK.orange, { line: 2, gold: 0.5 });
    b.fill("M0 2C-5 0-4-6 0-13C4-6 5 0 0 2Z", "#fff0b8", { gold: 0.4, lift: 0.8 });
  });

const teacup: Painted = (b, hue) => {
  // a clay cup, with its steam
  b.line("M-9-52C-18-62 0-68-9-80M9-52C0-62 18-68 9-80", INK.chalk, 3);
  b.fill("M-27-44H27C27-20 20-4 12 0H-12C-20-4-27-20-27-44Z", hue, { line: L });
  b.fill((p) => p.ellipse(0, -44, 27, 7, 0, 0, 7), "#8a4a22", { line: L });
  b.dots(-19, -26, 19, -26, 9.5, 2.6);
  b.line("M-20-14H20", INK.yellow, 3, { gold: 0.8 });
};

export const THINGS: Record<string, Painted> = {
  plant: (b) => {
    for (const [a, l, h] of [[-2.5, 46, 0], [-2.0, 58, 1], [-1.57, 64, 0], [-1.14, 58, 1], [-0.64, 46, 0]] as const) leaf(b, 0, -42, l, a, h ? INK.parrot : INK.leaf);
    pot(b);
  },
  "snake-plant": (b) => {
    for (const x of [-15, 0, 15]) b.at(x * 0.7, -40, 1, x * 0.012, () => {
      b.fill("M-7 0C-10-30-6-54 0-68C6-54 10-30 7 0Z", INK.leaf, { line: L });
      for (let i = 0; i < 4; i++) b.line(`M-5-${12 + i * 12}Q0-${17 + i * 12} 5-${12 + i * 12}`, INK.parrot, 2.4);
    });
    pot(b, 24, 32, INK.indigo);
  },
  "trailing-plant": (b) => {
    for (const s of [-1, 1]) for (let i = 0; i < 5; i++) leaf(b, s * (14 + i * 9), -44 + i * i * 2.2, 20, s > 0 ? 0.7 : Math.PI - 0.7, i % 2 ? INK.parrot : INK.leaf);
    leaf(b, -4, -44, 26, -2, INK.leaf);
    leaf(b, 4, -44, 26, -1.1, INK.parrot);
    pot(b, 22, 30);
  },
  succulent: (b) => {
    b.at(0, -36, 0.9, 0, () => lotus(b, INK.parrot));
    pot(b, 20, 26, INK.peacock);
  },
  flowers: (b) => {
    for (const [x, y, c] of [[-22, -84, INK.pink], [0, -98, INK.yellow], [22, -84, INK.red]] as const) {
      b.line(`M0-40Q${x * 0.3} -64 ${x}${y + 8}`, INK.leaf, 3.4);
      flower(b, x, y, 14, c, INK.yellow, 6);
    }
    leaf(b, 0, -44, 26, -2.4);
    leaf(b, 0, -44, 26, -0.74);
    b.fill("M-10-50C-8-42-24-34-24-18C-24-6-14 0 0 0C14 0 24-6 24-18C24-34 8-42 10-50Z", INK.indigo, { line: L });
    b.dots(-18, -18, 18, -18, 9, 2.4);
  },
  lamp: (b) => {
    glow(b, 0, -78, 40);
    b.fill("M-7-54H7V-40H-7Z", INK.yellow, { line: 2, gold: 0.9 });
    b.fill("M-9-42C-24-36-24-6-12 0H12C24-6 24-36 9-42Z", INK.leaf, { line: L });
    b.line("M-19-20Q0-12 19-20", INK.chalk, 3);
    b.fill("M-19-100H19L34-54H-34Z", "#ffe7a3", { line: L, gold: 0.4 });
    b.line("M-32-60H32", INK.red, 4);
  },
  "globe-lamp": (b) => {
    glow(b, 0, -48, 34);
    b.fill((p) => p.arc(0, -48, 27, 0, 7), "#ffe7a3", { line: L, gold: 0.4 });
    b.fill("M-18-20H18L22 0H-22Z", INK.brown, { line: L });
  },
  candles: (b) => {
    for (const [x, h] of [[-24, 40], [0, 56], [24, 34]] as const) {
      b.fill(`M${x - 7}-${h + 10}H${x + 7}V-10H${x - 7}Z`, INK.chalk, { line: L });
      flame(b, x, -h - 14, 0.85);
    }
    b.fill("M-40-12H40L32 0H-32Z", INK.yellow, { line: L, gold: 0.9 });
  },
  books: (b) => {
    for (const [y, w, x, c] of [[0, 74, 0, INK.red], [-20, 66, 4, INK.peacock], [-40, 58, -4, INK.yellow]] as const) {
      b.fill(`M${x - w / 2} ${y - 19}H${x + w / 2}V${y}H${x - w / 2}Z`, c, { line: L });
      b.fill(`M${x - w / 2 + 8} ${y - 14}H${x + w / 2 + 1}V${y - 5}H${x - w / 2 + 8}Z`, INK.chalk, { line: 1.6 });
    }
    b.line("M-22-66C-12-72 0-72 4-66M-22-66a8 8 0 1 0 .1 0M4-66a8 8 0 1 0 .1 0", INK.black, 2.4);
  },
  teapot: (b, hue) => {
    b.line("M34-40C56-46 54-12 30-14", INK.black, 8);
    b.line("M34-40C56-46 54-12 30-14", INK.yellow, 4, { gold: 0.8 });
    b.fill("M-32-34C-46-34-46-52-58-54L-52-60C-38-58-34-46-24-46Z", hue, { line: L });
    b.fill("M-36-26C-36-46-20-54 0-54C20-54 36-46 36-26C36-8 20 0 0 0C-20 0-36-8-36-26Z", hue, { line: L });
    b.fill("M-18-54C-14-64 14-64 18-54Z", INK.yellow, { line: L, gold: 0.8 });
    b.dot(0, -66, 5, INK.red, { line: 1.8 });
    flower(b, 0, -26, 14, INK.chalk, INK.yellow, 6);
  },
  "fruit-bowl": (b) => {
    for (const [x, y, c] of [[-22, -38, INK.orange], [0, -46, INK.yellow], [22, -38, INK.red], [-10, -34, INK.parrot], [12, -34, INK.orange]] as const) {
      b.dot(x, y, 14, c, { line: 2.2 });
      b.line(`M${x} ${y - 13}l2-5`, INK.black, 2);
    }
    b.fill("M-46-30H46C42-8 24-2 16 0H-16C-24-2-42-8-46-30Z", INK.peacock, { line: L });
    b.dots(-34, -18, 34, -18, 10, 2.5);
  },
  /** a record, half out of its sleeve */
  "record-sleeve": (b) => {
    b.dot(20, -36, 31, INK.black, { line: 3, lift: 0.7 });
    for (const r of [25, 20, 15]) b.line(`M${20 - r}-36a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`, "#4a3f3a", 1.2);
    b.dot(20, -36, 9, INK.orange, { line: 2 });
    b.fill("M-44-70H20V-2H-44Z", INK.pink, { line: 4 });
    b.line("M-38-64H14V-8H-38Z", INK.yellow, 2.4, { gold: 1 });
    b.petals(-12, -36, 8, 5, 21, 7, INK.chalk);
    b.dot(-12, -36, 6, INK.yellow, { gold: 1 });
  },
  "record-player": (b) => {
    // with the horn that a painter would give it
    b.fill("M-2-52C6-70 14-78 30-104C44-98 60-86 64-72C40-66 22-60 8-48Z", INK.yellow, { line: L, gold: 0.9 });
    b.fill((p) => p.ellipse(47, -88, 23, 9, 0.76, 0, 7), INK.red, { line: L });
    for (const t of [0.2, 0.5, 0.8]) b.line(`M4-50Q${20 + t * 10} ${-74 + t * 14} ${32 + t * 30} ${-102 + t * 28}`, INK.deep, 1.6);
    b.fill("M-46-30H40V0H-46Z", INK.brown, { line: L });
    b.fill("M-46-6H40V0H-46Z", INK.deep, { line: 1.6 });
    b.dots(-36, -17, 30, -17, 11, 2.6, INK.yellow);
    b.fill((p) => p.ellipse(-8, -35, 34, 8, 0, 0, 7), INK.black, { line: 2 });
    b.fill((p) => p.ellipse(-8, -35, 11, 3, 0, 0, 7), INK.red);
    b.line("M0-50L-4-38", INK.black, 3);
  },
  cushion: (b, hue) => {
    b.fill("M-40-52C-14-46 14-46 40-52C34-34 34-18 40 0C14-6-14-6-40 0C-34-18-34-34-40-52Z", hue, { line: L });
    b.line("M-32-44C-12-40 12-40 32-44C28-32 28-20 32-8C12-12-12-12-32-8C-28-20-28-32-32-44Z", INK.yellow, 2.6, { gold: 0.7 });
    flower(b, 0, -26, 14, INK.chalk, INK.yellow, 8);
    for (const [x, y] of [[-42, -54], [42, -54], [-42, 2], [42, 2]] as const) b.dot(x, y, 4.6, INK.red, { line: 1.6 });
  },
  throw: (b) => {
    const p = b.fill("M-44-46C-20-58 24-54 44-44C38-26 46-14 42 0C20-8-20 4-42-4C-48-20-40-32-44-46Z", INK.yellow, { line: L });
    b.inside(p, () => {
      for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) flower(b, -30 + i * 20, -40 + j * 16, 7.4, INK.chalk, INK.orange, 6);
    });
    b.line(p, INK.black, L);
    for (let i = 0; i < 8; i++) b.line(`M${-38 + i * 11}-2v9`, INK.chalk, 2.6);
  },
  picture: (b) => {
    b.fill("M-32-86H32V0H-32Z", INK.yellow, { line: L, gold: 0.8 });
    b.fill("M-24-78H24V-8H-24Z", INK.sky, { line: 2 });
    b.fill("M-24-30Q-8-44 4-30T24-32V-8H-24Z", INK.leaf, { line: 2 });
    b.dot(10, -60, 7, INK.red, { line: 1.6 });
  },
  chess: (b) => {
    b.fill("M-42-84H42V0H-42Z", INK.brown, { line: L });
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) b.fill(`M${-36 + x * 18} ${-78 + y * 18}h18v18h-18Z`, (x + y) % 2 ? INK.black : INK.chalk);
    b.fill("M-12-24C-10-42-12-46-4-58L0-68L6-60C18-56 16-34 12-24Z", INK.red, { line: 2 });
  },
};
for (const [as, is] of Object.entries({ blanket: "throw", sconce: "lamp", shelf: "books" })) THINGS[as] = THINGS[is]!;
THINGS.mug = teacup;

/** A clay lamp with its flame, for somebody who is not in the picture. */
export function diya(b: Brush, s = 1, lit = true) {
  b.at(0, 0, s, 0, () => {
    if (lit) glow(b, 24, -48, 22);
    b.fill("M-46-30C-30-24 28-24 48-36C46-10 24 0 0 0C-24 0-42-10-46-30Z", "#c2612c", { line: L });
    b.fill("M-46-30C-30-38 28-40 48-36C28-24-30-24-46-30Z", INK.yellow, { line: 2.2, gold: 0.7 });
    b.dots(-28, -14, 24, -14, 9, 2.4);
    if (lit) flame(b, 30, -40, 1.1);
    else b.line("M28-38L33-46", INK.black, 4);
  });
}

/** Papers pinned to a wall: a note and a photo, as many as there were (and no more than will fit). */
export function papers(b: Brush, notes: number, photos: number, stickers: number, w: number) {
  const all = [...Array(Math.min(notes, 5)).fill("n"), ...Array(Math.min(photos, 5)).fill("p"), ...Array(Math.min(stickers, 3)).fill("s")].slice(0, 9);
  all.sort(() => b.rnd() - 0.5);
  const rows = all.length > 5 ? 2 : 1;
  const per = Math.ceil(all.length / rows);
  all.forEach((k, i) => {
    const row = Math.floor(i / per);
    const n = row === rows - 1 ? all.length - per * (rows - 1) : per;
    const x = ((i % per) - (n - 1) / 2) * Math.min(86, w / per);
    b.at(x, (row - (rows - 1) / 2) * 78 + (i % 2 ? 5 : -5), rows > 1 ? 0.86 : 1.1, (b.rnd() - 0.5) * 0.24, () => {
      if (k === "s") return b.at(0, 0, 1, 0, () => flower(b, 0, 0, 22, INK.pink));
      b.fill("M-32-34H32V34H-32Z", k === "n" ? "#ffd84a" : INK.chalk, { line: L, lift: 0.75 });
      if (k === "n") for (let l = 0; l < 4; l++) b.line(`M-22 ${-14 + l * 12}C-10 ${-18 + l * 12} 0 ${-10 + l * 12} ${l === 3 ? 4 : 22} ${-14 + l * 12}`, INK.black, 2);
      else {
        b.fill("M-26-28H26V18H-26Z", INK.sky, { line: 1.6 });
        b.fill("M-26 6Q-12-8 0 6T26 2V18H-26Z", INK.leaf, { line: 1.6 });
        b.dot(12, -14, 6, INK.yellow, { line: 1.4 });
      }
      marigold(b, 0, -34, 5.5, INK.red);
    });
  });
}
