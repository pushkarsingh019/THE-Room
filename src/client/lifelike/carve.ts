// The room's name, as it is cut into the table: white where the knife went, soft at the edges.
export function carving(name: string): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = "#000";
  g.fillRect(0, 0, c.width, c.height);
  const font = (px: number) => `600 ${px}px "Caveat Variable", "Bradley Hand", cursive`;
  let px = 236;
  g.font = font(px);
  const w = g.measureText(name).width;
  if (w > 940) px = Math.max(70, Math.floor((px * 940) / w));
  g.font = font(px);
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.filter = "blur(2.2px)";
  g.fillStyle = "#fff";
  g.strokeStyle = "#fff";
  g.lineWidth = Math.max(1, px / 46);
  g.fillText(name, 512, 134);
  g.strokeText(name, 512, 134);
  g.filter = "none";
  return c;
}
