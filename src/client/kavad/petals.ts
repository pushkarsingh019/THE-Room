// Marigold petals, a handful, when the innermost doors open for the first time.
const HUES = ["#f59a14", "#ffb81f", "#e8701a", "#ffd257", "#d94f86"];

export function petals(c: HTMLCanvasElement) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const g = c.getContext("2d");
  if (!g) return;
  const k = Math.min(2, devicePixelRatio || 1);
  const [w, h] = [c.clientWidth, c.clientHeight];
  c.width = w * k;
  c.height = h * k;
  const r = Math.random;
  const all = Array.from({ length: Math.round(Math.min(90, 34 + w / 22)) }, () => ({
    x: w * (0.5 + (r() - 0.5) * 0.9),
    y: -20 - r() * h * 0.55,
    fall: 70 + r() * 80,
    sway: 18 + r() * 34,
    slow: 0.7 + r() * 1.1,
    at: r() * 7,
    size: 5 + r() * 7,
    turn: r() * 7,
    spin: (r() - 0.5) * 2.4,
    tip: 1.2 + r() * 2.2,
    hue: HUES[Math.floor(r() * HUES.length)]!,
    near: 0.55 + r() * 0.7,
  }));
  let last = performance.now();
  const start = last;
  const step = (t: number) => {
    const dt = Math.min(0.05, (t - last) / 1000);
    last = t;
    const s = (t - start) / 1000;
    g.setTransform(k, 0, 0, k, 0, 0);
    g.clearRect(0, 0, w, h);
    let left = false;
    for (const p of all) {
      p.y += p.fall * p.near * dt;
      p.turn += p.spin * dt;
      if (p.y > h + 20) continue;
      left = true;
      // it slides to and fro, and is seen now flat and now on its edge
      const flat = Math.cos(s * p.tip + p.at);
      g.save();
      g.translate(p.x + Math.sin(s * p.slow + p.at) * p.sway, p.y);
      g.rotate(p.turn + Math.cos(s * p.slow + p.at) * 0.5);
      g.scale(p.near, p.near * (0.25 + 0.75 * Math.abs(flat)));
      const [a, b] = [p.size, p.size * 0.72];
      const c = g.createLinearGradient(0, -a, 0, a);
      c.addColorStop(0, p.hue);
      c.addColorStop(1, flat > 0 ? "#b5450f" : "#c9600f");
      g.fillStyle = c;
      g.beginPath();
      g.moveTo(0, a);
      g.bezierCurveTo(-b * 1.3, a * 0.2, -b, -a, -b * 0.3, -a * 0.9);
      g.quadraticCurveTo(0, -a * 0.68, b * 0.3, -a * 0.9);
      g.bezierCurveTo(b, -a, b * 1.3, a * 0.2, 0, a);
      g.fill();
      g.restore();
    }
    if (left && c.isConnected) requestAnimationFrame(step);
    else c.width = c.height = 0;
  };
  requestAnimationFrame(step);
}
