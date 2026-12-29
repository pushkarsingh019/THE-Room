// What a kavad is painted with. Everything here faces to the right and stands on y = 0; the painter turns it round by
// painting it in a mirror (Brush.at with sx below 0).
import { INK, path, type Brush, type Hue } from "./brush";

const { sin, cos, PI, hypot } = Math;
const TAU = PI * 2;

// ---------------------------------------------------------------- animals

/** A peacock with its train behind it: 350 wide (from -262 to 84), 215 high. */
export function peacock(b: Brush, body: Hue = INK.peacock, wing: Hue = INK.orange) {
  // the train first, with its eyes
  const train = path("M-22-98C-90-128-190-108-250-36C-268-14-262 4-244 4C-214 2-196-14-170-18C-120-26-80-34-50-48Z");
  b.fill(train, INK.leaf, { line: 3.4 });
  b.inside(train, () => {
    for (let i = 0; i < 13; i++) {
      const t = i / 12;
      b.line(`M-34-74C-90 ${-104 + t * 62}-170 ${-104 + t * 88}-262 ${-72 + t * 84}`, i % 2 ? INK.parrot : "#1f5c2c", 3, { lift: 0.6 });
    }
    for (let row = 0; row < 5; row++) {
      const n = 3 + (row > 1 ? 1 : 0);
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n;
        const x = -92 - row * 34 - t * 8;
        const [top, foot] = [-108 + row * row * 3.4 + row * 5, -34 + row * 7.5];
        eye(b, x, top + (foot - top) * (0.1 + t * 0.84), 10.5 + row * 0.7);
      }
    }
  });
  b.line(train, INK.black, 3.4);
  // legs
  for (const [x, d] of [[-6, -3], [16, 3]] as const) b.line(`M${x}-46L${x + d}-2M${x + d - 11} 0L${x + d}-3L${x + d + 13} 0M${x + d}-3L${x + d + 3} 2`, INK.black, 3.6);
  // body and neck
  const s = path("M-56-60C-44-92-6-100 14-114C28-126 22-150 28-170C32-188 52-194 63-182L85-171L63-166C57-150 63-134 64-112C66-74 36-42 2-41C-24-40-46-46-56-60Z");
  b.fill(s, body, { line: 3.6 });
  b.inside(s, () => {
    // small scales down the breast
    for (let y = 0; y < 7; y++) for (let x = 0; x < 4; x++) b.line(`M${22 + x * 11 + (y % 2) * 5.5} ${-150 + y * 13}q5.5 7 11 0`, "#7fd0d6", 1.7, { lift: 0.75 });
    b.fill("M46-196L70-192L66-164L50-166Z", INK.chalk);
    b.fill("M44-198C60-204 72-192 66-184C58-184 50-180 44-172Z", body);
  });
  b.line(s, INK.black, 3.6);
  b.fill("M63-182L86-171L63-166Z", INK.yellow, { line: 2.4 });
  almond(b, 56, -176, 9, 5.4);
  b.ring(38, -122, 20, 12, 7, 2.3, INK.yellow, 0.1, PI - 0.5);
  // wing
  const w = path("M34-92C30-58-12-48-62-64C-38-72-30-92-8-98C10-102 32-106 34-92Z");
  b.fill(w, wing, { line: 3 });
  b.inside(w, () => {
    for (let i = 0; i < 5; i++) b.line(`M${28 - i * 17}-104C${10 - i * 17}-92 ${10 - i * 17}-70 ${22 - i * 17}-50`, i % 2 ? INK.yellow : INK.deep, 4);
    b.dots(18, -84, 0, -82, 9, 2.4);
  });
  b.line(w, INK.black, 3);
  // crown
  for (let i = 0; i < 5; i++) {
    const a = -PI / 2 - 0.75 + i * 0.33;
    const [x, y] = [50 + cos(a) * 30, -188 + sin(a) * 30];
    b.line(`M50-189L${x} ${y}`, INK.black, 2);
    b.dot(x, y, 4, i % 2 ? INK.yellow : INK.peacock, { line: 1.6 });
  }
}
const eye = (b: Brush, x: number, y: number, r: number) => {
  b.fill((p) => p.ellipse(x, y, r * 1.12, r, 0, 0, 7), INK.yellow, { line: 2, gold: 0.75, lift: 0.8 });
  b.fill((p) => p.ellipse(x + r * 0.12, y, r * 0.66, r * 0.6, 0, 0, 7), INK.peacock, { lift: 0.86 });
  b.fill((p) => p.ellipse(x + r * 0.22, y, r * 0.3, r * 0.3, 0, 0, 7), INK.black, { lift: 0.9 });
};
/** The long eye that everybody in these pictures has, bird or elephant. */
export function almond(b: Brush, x: number, y: number, w: number, h: number, look = 0.1) {
  b.fill((p) => {
    p.moveTo(x - w, y);
    p.quadraticCurveTo(x - w * 0.1, y - h * 1.5, x + w, y + h * 0.1);
    p.quadraticCurveTo(x, y + h * 1.3, x - w, y);
  }, INK.chalk, { line: Math.max(1.3, w * 0.2) });
  b.dot(x + w * look, y - h * 0.05, h * 0.62, INK.black);
}

/** A parrot on a twig: 60 wide, 96 high, its tail below y = 0. */
export function parrot(b: Brush) {
  b.fill("M-14-20L-34 38L-20 40L2-10Z", "#1f5c2c", { line: 2.6 });
  b.fill("M-20-26C-20-58 0-86 24-86C40-86 44-70 36-60C34-38 22-10-4-6C-16-6-20-14-20-26Z", INK.parrot, { line: 3 });
  b.fill("M-14-24C-10-48 4-58 18-54C16-32 4-14-12-10Z", INK.leaf, { line: 2.4 });
  b.fill("M34-80C48-82 50-68 42-58C38-64 34-66 30-66Z", INK.red, { line: 2.2 });
  b.line("M10-64C18-58 28-58 34-60", INK.red, 3.4);
  almond(b, 25, -74, 5.5, 4);
  b.line("M4-8L4 2M12-10L14 2", INK.black, 2.6);
}

/** What an animal of a king wears on its back. */
function cloth(b: Brush, s: string, hue: Hue, hem: [number, number, number, number]) {
  const p = path(s);
  b.fill(p, hue, { line: 3 });
  b.inside(p, () => {
    b.line(p, INK.yellow, 12, { gold: 0.8, lift: 0.75 });
    b.line(p, INK.black, 3);
    const [x0, , x1, y1] = hem;
    for (let y = y1 - 46; y < y1 - 8; y += 13) b.dots(x0 + 12 + (y % 2) * 5, y, x1 - 12, y, 13, 2);
  });
  b.line(p, INK.black, 3);
  const [x0, , x1, y1] = hem;
  for (let i = 0; i <= 6; i++) b.dot(x0 + 4 + ((x1 - x0 - 8) * i) / 6, y1 + 5, 4, i % 2 ? INK.yellow : INK.chalk, { line: 1.4 });
}

/** An elephant with a lotus in its raised trunk: 230 wide, 175 high. */
export function elephant(b: Brush, step = 0, hue: Hue = "#4d5f73", cover: Hue = INK.red) {
  const far = "#344253";
  b.fill(`M-62-54L${-70 - step} 0H${-44 - step}L-38-54Z`, far, { line: 3 });
  b.fill(`M22-54L${30 + step} 0H${56 + step}L48-54Z`, far, { line: 3 });
  b.line("M-80-92C-96-84-96-60-92-44", INK.black, 5);
  b.line("M-80-92C-96-84-96-60-92-44", hue, 2.4);
  b.fill("M-92-46L-100-30L-88-28L-84-46Z", INK.black);
  const s = path(
    `M${-80 + step} 0L-82-58C-88-104-54-126-8-124C14-124 30-120 42-112C52-132 82-134 94-114C102-102 104-92 114-90C126-88 132-100 128-112C126-122 130-132 140-132C152-132 156-112 150-96C142-74 116-64 98-70C88-74 80-66 74-56C70-48 60-44 54-42L${54 - step} 0H${26 - step}L26-42C6-36-24-36-44-42L${-48 + step} 0Z`,
  );
  b.fill(s, hue, { line: 3.8 });
  b.inside(s, () => {
    b.line("M100-92C112-82 128-86 138-100", "#8fa3b5", 2);
    b.line("M104-84C116-74 134-78 144-96", "#8fa3b5", 2);
    for (const x of [-80 + step, 26 - step]) b.fill(`M${x - 4}-12H${x + 38}V2H${x - 4}Z`, INK.yellow, { gold: 0.8, line: 2 });
  });
  cloth(b, "M-62-122C-36-132 6-132 28-122L30-62C4-56-40-56-66-62Z", cover, [-66, -122, 30, -58]);
  b.fill("M-66-120C-36-134 4-134 32-120L30-112C4-124-38-124-64-112Z", INK.yellow, { line: 2.4, gold: 0.8 });
  // the ear, and the painted forehead
  b.fill("M46-112C28-112 24-78 40-62C52-62 66-78 66-98C64-108 56-112 46-112Z", "#64788d", { line: 3 });
  b.ring(46, -88, 11, 15, 9, 1.9, INK.pink);
  b.ring(82, -112, 12, 9, 6, 2.2, INK.yellow, PI, TAU);
  b.dot(82, -113, 4, INK.red);
  almond(b, 80, -96, 7.5, 5);
  b.fill("M88-78C100-70 114-72 122-66C112-60 96-62 84-70Z", INK.chalk, { line: 2.2 });
  b.at(140, -134, 0.62, 0.1, () => lotus(b));
}

/** A camel with a letter under its saddle: 190 wide, 178 high. */
export function camel(b: Brush, step = 0, hue: Hue = "#d9a463", cover: Hue = INK.indigo) {
  const far = "#a8743d";
  b.fill(`M-44-62L${-56 - step} 0H${-44 - step}L-28-62Z`, far, { line: 2.8 });
  b.fill(`M26-62L${36 + step} 0H${48 + step}L42-62Z`, far, { line: 2.8 });
  b.line("M-66-84C-78-74-78-58-74-46", INK.black, 4);
  b.fill("M-76-48L-82-34L-72-32L-69-48Z", INK.black);
  const s = path(
    `M${-66 + step} 0L-60-52C-76-62-78-90-60-98C-46-104-38-106-30-118C-18-138 8-138 18-118C24-106 34-100 44-98C58-96 64-112 68-128C72-150 80-166 96-170C108-174 126-166 130-154C130-146 118-144 106-146C96-146 94-134 90-118C84-92 68-70 48-60L${52 - step} 0H${38 - step}L30-54C10-48-20-48-38-54L${-52 + step} 0Z`,
  );
  b.fill(s, hue, { line: 3.6 });
  b.inside(s, () => {
    b.line("M52-94C66-96 74-112 80-134", "#f0cf94", 5, { lift: 0.55 });
    for (const x of [-64 + step, 38 - step]) b.fill(`M${x - 6}-10H${x + 22}V2H${x - 6}Z`, INK.red, { line: 1.8 });
  });
  b.fill("M90-168C86-180 90-186 96-184C100-180 100-174 98-169Z", hue, { line: 2.4 });
  almond(b, 107, -159, 6, 4.2);
  b.line("M122-150C116-149 112-149 108-151", INK.black, 1.8);
  // bridle and collar, with tassels
  b.line("M100-170L104-146M126-160L104-157", INK.red, 3);
  b.line("M66-118C74-114 82-114 90-118", INK.yellow, 6, { gold: 0.8 });
  for (let i = 0; i < 5; i++) b.dot(66 + i * 6, -110 + sin((i / 4) * PI) * 4, 3.4, i % 2 ? INK.red : INK.chalk, { line: 1.2 });
  cloth(b, "M-42-108C-32-120-26-136-6-136C12-136 20-118 32-106L34-66C10-60-20-60-46-66Z", cover, [-46, -120, 34, -62]);
  b.fill("M-20-128C-14-140 6-140 12-128L8-122H-16Z", INK.red, { line: 2.4 });
  // the letter
  b.at(-4, -90, 1, -0.12, () => {
    b.fill("M-19-13H19V13H-19Z", INK.chalk, { line: 2, lift: 0.9 });
    b.line("M-19-13L0 3L19-13", INK.black, 1.6);
    b.dot(0, 2, 4.4, INK.red);
  });
}

// ---------------------------------------------------------------- flowers and leaves

/** A lotus from the side: 80 wide, 52 high, its stalk at 0, 0. */
export function lotus(b: Brush, hue: Hue = INK.pink) {
  const petal = (a: number, l: number, w: number, c: Hue) => b.at(0, 0, 1, a, () => b.fill(`M0 0C${-w} ${-l * 0.4} ${-w * 0.8} ${-l * 0.8} 0 ${-l}C${w * 0.8} ${-l * 0.8} ${w} ${-l * 0.4} 0 0Z`, c, { line: 2.2, lift: 0.7 }));
  for (const a of [-1.25, 1.25]) petal(a, 42, 11, INK.chalk);
  for (const a of [-0.8, 0.8]) petal(a, 48, 13, hue);
  for (const a of [-0.38, 0.38]) petal(a, 52, 13, INK.chalk);
  petal(0, 54, 14, hue);
}

/** Lotus or rose seen from above. */
export function flower(b: Brush, x: number, y: number, r: number, hue: Hue = INK.pink, heart: Hue = INK.yellow, n = 8) {
  const line = Math.max(1.1, r * 0.075);
  b.petals(x, y, n, r * 0.24, r, r * 0.33, INK.chalk, { line, lift: 0.62 }, PI / n);
  b.petals(x, y, n, r * 0.2, r * 0.82, r * 0.27, hue, { line, lift: 0.72 });
  b.dot(x, y, r * 0.27, heart, { line, gold: 0.7, lift: 0.9 });
  if (r > 16) b.ring(x, y, r * 0.38, r * 0.38, n, r * 0.05, INK.chalk);
}

export function leaf(b: Brush, x: number, y: number, l: number, a: number, hue: Hue = INK.leaf) {
  b.at(x, y, 1, a, () => {
    b.fill(`M0 0C${l * 0.3} ${-l * 0.36} ${l * 0.75} ${-l * 0.26} ${l} 0C${l * 0.75} ${l * 0.26} ${l * 0.3} ${l * 0.36} 0 0Z`, hue, { line: Math.max(1.2, l * 0.06), lift: 0.6 });
    b.line(`M${l * 0.12} 0H${l * 0.8}`, INK.parrot, Math.max(1, l * 0.045));
  });
}

/** A marigold garland that hangs from one point to another. */
export function garland(b: Brush, x0: number, y0: number, x1: number, y1: number, sag: number, r = 7) {
  const long = hypot(x1 - x0, y1 - y0) + sag * 1.4;
  const n = Math.round(long / (r * 1.7));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const [x, y] = [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t + sag * 4 * t * (1 - t)];
    marigold(b, x, y, r, i % 5 === 2 ? INK.chalk : i % 2 ? INK.orange : INK.yellow);
  }
}
export function marigold(b: Brush, x: number, y: number, r: number, hue: Hue) {
  const p = path((p) => {
    for (let i = 0; i <= 16; i++) {
      const a = (i / 16) * TAU;
      const d = r * (i % 2 ? 0.9 : 1.08);
      i ? p.lineTo(x + cos(a) * d, y + sin(a) * d) : p.moveTo(x + d, y);
    }
  });
  b.fill(p, hue, { line: Math.max(1, r * 0.16), lift: 0.8 });
  if (r > 4) b.line((q) => q.arc(x, y, r * 0.5, 0.4, 5.2), hue === INK.chalk ? "#d8c7a0" : INK.deep, Math.max(0.8, r * 0.12));
}

/** Mango leaves on a thread over a door: the sign that somebody is welcome. */
export function toran(b: Brush, x0: number, x1: number, y: number, l = 34) {
  const n = Math.round((x1 - x0) / (l * 0.62));
  for (let i = 0; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n;
    if (i % 2) leaf(b, x, y, l, PI / 2 + (b.rnd() - 0.5) * 0.12, i % 4 === 1 ? INK.leaf : INK.parrot);
    else marigold(b, x, y + 5, l * 0.19, INK.orange);
  }
  b.line(`M${x0} ${y}H${x1}`, INK.red, 3);
}

/** A tree with everything in it: `w` and `h` of its crown, on a trunk of `t`. */
export function tree(b: Brush, w: number, h: number, t: number, fruit: Hue = INK.yellow) {
  b.fill(`M-9 0C-5-${t * 0.4}-6-${t * 0.8}-14-${t + 10}H14C6-${t * 0.8} 5-${t * 0.4} 9 0Z`, INK.brown, { line: 3 });
  const crown = path((p) => p.ellipse(0, -t - h / 2, w / 2, h / 2, 0, 0, 7));
  b.fill(crown, "#1d4f29", { line: 3.4 });
  b.inside(crown, () => {
    const rows = Math.round(h / 20);
    const half = Math.ceil(w / 40);
    for (let r = 0; r <= rows; r++)
      for (let i = -half; i <= half; i++) {
        const x = i * 20 + (r % 2) * 10;
        leaf(b, x, -t - h + r * 20 + 14, 17, -PI / 2 + x / w, (r + i) % 3 ? INK.leaf : INK.parrot);
      }
    for (let r = 0; r < rows - 1; r++) for (let i = 1 - (half >> 1) * 2; i < half; i++) if ((r + i) % 2 === 0) b.dot(i * 26 + (r % 2) * 8, -t - h + r * 24 + 26, 5.5, fruit, { line: 1.6, gold: 0.4 });
  });
  b.line(crown, INK.black, 3.4);
}

// ---------------------------------------------------------------- the sky

/** Clouds as they are in the old pictures: curls of white on blue. */
export function cloud(b: Brush, x: number, y: number, s: number, hue: Hue = INK.chalk, line: Hue = "#5b87a8") {
  b.at(x, y, s, 0, () => {
    b.fill("M-60 0C-74-2-76-22-58-24C-60-42-34-50-24-38C-16-58 16-58 22-38C36-48 58-38 52-22C70-20 70 0 54 0Z", hue, { line: 2.4, ink: line, lift: 0.7 });
    b.line("M-46-8C-52-14-46-22-40-18M-14-12C-24-20-14-34-4-26C2-20-2-12-8-14M28-8C20-14 26-26 36-20C42-16 38-8 32-10", line, 2.2);
  });
}

const face = (b: Brush, r: number, ink: Hue, side: 1 | -1) => {
  b.at(0, 0, side * r, 0, () => {
    // (half a face, looking straight at you)
    b.line("M0.1-0.14C0.2-0.3 0.42-0.32 0.56-0.2", ink, 0.055);
    b.fill("M0.13-0.06C0.24-0.18 0.44-0.18 0.55-0.04C0.42 0.05 0.24 0.05 0.13-0.06Z", INK.chalk, { line: 0.035, ink });
    b.fill((p) => p.arc(0.34, -0.065, 0.068, 0, 7), ink);
    b.line("M0.06-0.1C0.08 0.06 0.1 0.12 0.12 0.18C0.1 0.24 0.04 0.24 0 0.24", ink, 0.04);
    b.line("M0 0.43C0.1 0.45 0.22 0.43 0.3 0.35", ink, 0.045);
    b.fill("M0 0.39C0.05 0.36 0.1 0.36 0.2 0.4C0.12 0.49 0.05 0.5 0 0.5Z", INK.red, { line: 0.02, ink });
    b.dot(0.55, 0.2, 0.09, "#ef8a4b", { lift: 0.6 });
  });
};

export interface Orb {
  moon: boolean;
  /** how much of the moon is lit, 0 to 1, and whether it is growing */
  lit: number;
  waxing: boolean;
}

/** The sun or the moon of one hour, with a face: `r` to its edge, its rays further. */
export function orb(b: Brush, o: Orb, r: number) {
  if (!o.moon) {
    rays(b, r, 0, TAU, 24);
    b.fill((p) => p.arc(0, 0, r, 0, 7), INK.yellow, { line: r * 0.05, gold: 0.9, lift: 0.8 });
    face(b, r, INK.black, 1);
    face(b, r, INK.black, -1);
    b.dot(0, -r * 0.42, r * 0.075, INK.red);
    return;
  }
  const disc = path((p) => p.arc(0, 0, r, 0, 7));
  b.fill(disc, "#22335f", { line: r * 0.05, ink: "#0d1630" });
  b.inside(disc, () => b.fill(moonShape(r, o), "#f3ecd2", { lift: 0.8, gold: 0.25 }));
  b.at(0, 0, 1, 0, () => {
    face(b, r * 0.8, "#1a2340", 1);
    face(b, r * 0.8, "#1a2340", -1);
  });
  b.line(disc, "#0d1630", r * 0.05);
}
const moonShape = (r: number, o: Orb) =>
  path((p) => {
    // the lit limb is on the right while it grows
    const s = o.waxing ? 1 : -1;
    const k = (1 - 2 * o.lit) * r; // where the edge of the shade crosses the middle
    p.moveTo(0, -r);
    p.arc(0, 0, r, -PI / 2, PI / 2, s < 0);
    p.ellipse(0, 0, Math.abs(k), r, 0, PI / 2, -PI / 2, k * s > 0);
  });
function rays(b: Brush, r: number, from: number, to: number, n: number) {
  for (let i = 0; i < n; i++) {
    const a = from + ((i + 0.5) / n) * (to - from);
    const long = i % 2 ? 1.62 : 1.38;
    b.at(0, 0, 1, a + PI / 2, () =>
      i % 2
        ? b.fill(`M${-r * 0.1}-${r}C${-r * 0.16}-${r * 1.2} ${r * 0.1}-${r * 1.36} 0-${r * long}C${r * 0.2}-${r * 1.4} ${r * 0.02}-${r * 1.2} ${r * 0.1}-${r}Z`, INK.orange, { line: r * 0.028, gold: 0.5, lift: 0.7 })
        : b.fill(`M${-r * 0.11}-${r}L0-${r * long}L${r * 0.11}-${r}Z`, INK.yellow, { line: r * 0.028, gold: 0.85, lift: 0.75 }),
    );
  }
}

/**
 * One face over the doors, half of it the sky of the one and half that of the other: the sun where it is day, the moon
 * where it is night. `left` and `right`: whose sky is on which side.
 */
export function bothSkies(b: Brush, left: Orb, right: Orb, r: number) {
  const half = (o: Orb, side: -1 | 1) => {
    const box = path((p) => p.rect(side < 0 ? -r * 3 : 0, -r * 3, r * 3, r * 6));
    b.inside(box, () => {
      const [from, to] = side < 0 ? [PI / 2, PI * 1.5] : [-PI / 2, PI / 2];
      if (!o.moon) {
        rays(b, r, from, to, 12);
        b.fill((p) => p.arc(0, 0, r, 0, 7), INK.yellow, { line: r * 0.045, gold: 0.92, lift: 0.8 });
      } else {
        for (let i = 0; i < 9; i++) {
          const a = from + ((i + 0.5) / 9) * (to - from);
          star(b, cos(a) * r * (i % 2 ? 1.5 : 1.28), sin(a) * r * (i % 2 ? 1.5 : 1.28), r * (i % 2 ? 0.085 : 0.12));
        }
        b.fill((p) => p.arc(0, 0, r, 0, 7), "#8ea0bd", { line: r * 0.045, ink: "#0d1630", gold: 0.2, lift: 0.8 });
        // its thin rim of shade, and a few of its seas
        b.inside(path((p) => p.arc(0, 0, r, 0, 7)), () => {
          b.fill((p) => p.arc(-side * r * 0.14, 0, r, 0, 7), "#e6e9ec", { gold: 0.25, lift: 0.8 });
          for (const [x, y, s] of [[0.66, -0.5, 0.09], [0.8, 0.1, 0.06], [0.52, 0.66, 0.08], [0.3, -0.7, 0.05]] as const) b.dot(side * x * r, y * r, s * r, "#b9c3d2");
        });
      }
      face(b, r, o.moon ? "#1a2340" : INK.black, side);
    });
  };
  half(left, -1);
  half(right, 1);
  b.dot(0, -r * 0.42, r * 0.07, INK.red, { line: r * 0.02 });
}

export function star(b: Brush, x: number, y: number, r: number, hue: Hue = "#fbf3d6") {
  b.fill((p) => {
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU - PI / 2;
      const d = i % 2 ? r * 0.36 : i % 4 ? r * 0.7 : r * 1.15;
      i ? p.lineTo(x + cos(a) * d, y + sin(a) * d) : p.moveTo(x + cos(a) * d, y + sin(a) * d);
    }
    p.closePath();
  }, hue, { gold: 0.6, lift: 0.85 });
}

/** A crane on its way home. */
export function crane(b: Brush, x: number, y: number, s: number, flap = 0) {
  b.at(x, y, s, -0.12, () => {
    b.line("M-26 3L-44 7", INK.black, 1.8);
    b.fill(`M-4-3C-16-${20 + flap * 8}-26-${26 + flap * 8}-34-${24 + flap * 8}C-26-14-18-4-8 2Z`, INK.chalk, { line: 1.6 });
    b.fill("M-28 2C-14-6 6-6 14-2C24-4 32-6 40-6L46-4L38-2C28 0 20 3 10 5C-4 8-18 7-28 2Z", INK.chalk, { line: 1.6 });
    b.fill(`M6-3C0-${22 + flap * 8}-4-${30 + flap * 8}-12-${34 + flap * 8}C2-${28 + flap * 6} 14-14 14-1Z`, INK.chalk, { line: 1.6 });
    b.dot(38, -5.4, 1.7, INK.red);
  });
}

// ---------------------------------------------------------------- frames

/** A pointed arch with scallops, as over a door in a haveli: the opening from x0 to x1, its springing at y1, its point at y0. */
export function cusped(x0: number, y0: number, x1: number, y1: number, foot: number, n = 4): (p: Path2D) => void {
  const mid = (x0 + x1) / 2;
  const at = (t: number, s: number): [number, number] => {
    // from the springing (0) to the point (1), along a pointed curve
    const x = (1 - t) ** 1.0 * Math.sqrt(1 - t * t * 0.55);
    return [mid + s * (x1 - mid) * x, y1 + (y0 - y1) * sin((t * PI) / 2) ** 0.92];
  };
  return (p) => {
    p.moveTo(x0, foot);
    p.lineTo(x0, y1);
    const go = (s: number, up: boolean) => {
      for (let i = 0; i < n; i++) {
        const [t0, t1] = up ? [i / n, (i + 1) / n] : [1 - i / n, 1 - (i + 1) / n];
        const [ax, ay] = at(t0, s);
        const [bx, by] = at(t1, s);
        // each cusp swells away from the opening
        const [dx, dy] = [bx - ax, by - ay];
        const l = hypot(dx, dy) || 1;
        const out = (up === s < 0 ? -1 : -1) * l * 0.42;
        const [nx, ny] = [(-dy / l) * out, (dx / l) * out];
        const last = up ? i === n - 1 : i === 0;
        if (last) p.quadraticCurveTo(up ? (ax + bx) / 2 - nx * 0.1 : (ax + bx) / 2 - nx * 0.1, up ? ay - Math.abs(dy) * 0.1 : by - Math.abs(dy) * 0.1, bx, by);
        else p.bezierCurveTo(ax - nx * 1.2 + dx * 0.05, ay - ny * 1.2 + dy * 0.05, bx - nx * 1.2 - dx * 0.05, by - ny * 1.2 - dy * 0.05, bx, by);
      }
    };
    go(-1, true);
    go(1, false);
    p.lineTo(x1, foot);
    p.closePath();
  };
}

/** The borders round a panel, from the edge in. What is left inside is what it gives back. */
export function border(b: Brush, x: number, y: number, w: number, h: number, hue: Hue, kind: "dots" | "teeth" | "vine" = "teeth") {
  const ring = (d: number, t: number) => path((p) => {
    p.rect(x + d, y + d, w - d * 2, h - d * 2);
    p.rect(x + d + t, y + d + t, w - (d + t) * 2, h - (d + t) * 2);
  });
  const band = (d: number, t: number, c: Hue, how = {}) => {
    const p = ring(d, t);
    b.colour.fillStyle = c;
    b.colour.fill(p, "evenodd");
    b.stuff.fillStyle = `rgb(150,${(how as any).gold ? 200 : 0},0)`;
    b.stuff.fill(p, "evenodd");
  };
  band(0, 5, INK.black);
  band(5, 21, INK.yellow, { gold: kind === "vine" ? 0 : 1 });
  const each = (gap: number, what: (x: number, y: number, a: number, i: number) => void) => {
    const m = 15.5;
    const across = Math.round((w - m * 2) / gap);
    const down = Math.round((h - m * 2) / gap);
    for (let i = 0; i < across; i++) {
      const t = x + m + ((w - m * 2) * (i + 0.5)) / across;
      what(t, y + m, 0, i);
      what(t, y + h - m, PI, i);
    }
    for (let i = 0; i < down; i++) {
      const t = y + m + ((h - m * 2) * (i + 0.5)) / down;
      what(x + m, t, -PI / 2, i);
      what(x + w - m, t, PI / 2, i);
    }
  };
  if (kind === "teeth") each(19, (px, py, a) => b.at(px, py, 1, a, () => b.fill("M-9.5-10H9.5L0 9Z", hue, { lift: 0.62 })));
  else if (kind === "dots") each(21, (px, py, _a, i) => (i % 2 ? b.dot(px, py, 6.4, INK.red, { line: 1.4 }) : b.dot(px, py, 5, INK.leaf, { line: 1.4 })));
  else
    each(30, (px, py, a, i) =>
      b.at(px, py, 1, a, () => {
        b.line(i % 2 ? "M-15 0Q0-9 15 0" : "M-15 0Q0 9 15 0", INK.leaf, 2.6);
        i % 2 ? b.dot(0, 3, 5, INK.red, { line: 1.3 }) : leaf(b, -7, -2, 14, -0.3, INK.leaf);
      }),
    );
  band(26, 4, INK.black);
  const inner = 38;
  b.dots(x + inner, y + inner, x + w - inner, y + inner, 11, 2.5);
  b.dots(x + inner, y + h - inner, x + w - inner, y + h - inner, 11, 2.5);
  b.dots(x + inner, y + inner + 11, x + inner, y + h - inner - 11, 11, 2.5);
  b.dots(x + w - inner, y + inner + 11, x + w - inner, y + h - inner - 11, 11, 2.5);
  return { x: x + 46, y: y + 46, w: w - 92, h: h - 92 };
}

/** Small flowers strewn over a bare ground, as no painter leaves one empty. */
export function strewn(b: Brush, x: number, y: number, w: number, h: number, gap: number, hue: Hue = INK.chalk) {
  const [nx, ny] = [Math.round(w / gap), Math.round(h / gap)];
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const px = x + ((i + 0.5 + (j % 2 ? 0.25 : -0.25)) * w) / nx + (b.rnd() - 0.5) * 3;
      const py = y + ((j + 0.5) * h) / ny + (b.rnd() - 0.5) * 3;
      for (let k = 0; k < 4; k++) b.dot(px + cos((k * PI) / 2 + PI / 4) * 3.6, py + sin((k * PI) / 2 + PI / 4) * 3.6, 1.7, hue);
      b.dot(px, py, 1.6, INK.yellow);
    }
}
