// The page that tests/e2e/cutout.mjs opens: puts the pictures of a clip through the very code the room uses, one after
// another, and hands back what came out.
import { beyondOf, steadier, type Beyond } from "../../src/client/lifelike/cut/beyond";
import { cut } from "../../src/client/lifelike/cut/cutter";
import { PersonPainter, type Light } from "../../src/client/lifelike/cut/paint";
import { shapeOf, type Shape } from "../../src/client/lifelike/cut/person";

const DAY: Light = { tint: [1.02, 1, 0.97], bright: 1, left: [0.45, 0.42, 0.38], right: [0.25, 0.24, 0.22], shade: 0.35, dark: [0.34, 0.2] };
const send = (name: string, body: Blob | Uint8Array) => fetch(`/out/${name}`, { method: "POST", body: body as BodyInit });

/** `show`: which pictures to keep, painted over a wall and a sofa. The outline of every one is kept, 480 wide. */
async function run(clip: string, n: number, fps: number, tag: string, show: number[], below: number) {
  const canvas = document.createElement("canvas");
  const painter = new PersonPainter(canvas) as any;
  const pic = document.createElement("canvas");
  let beyond: Beyond | null = null;
  const ms: number[] = [];
  let nobody = 0;
  let seen: Shape | null = null;
  for (let i = 0; i < n; i++) {
    const img = new Image();
    img.src = `/frames/${clip}/${String(i + 1).padStart(4, "0")}.jpg`;
    await img.decode();
    pic.width = img.width;
    pic.height = img.height;
    pic.getContext("2d")!.drawImage(img, 0, 0);
    const t = performance.now();
    const mask = (await cut(pic, clip)) ?? (await cut(pic, clip)); // (the graphics chip can drop everything, when others are busy with it)
    ms.push(performance.now() - t);
    if (!mask) throw new Error("no outline");
    const shape = shapeOf(mask.data, mask.w, mask.h, seen);
    seen = shape;
    if (!shape) nobody++;
    const use = shape ?? { top: 0.2, x: 0.5, width: 0.2 };
    beyond = steadier(beyond, beyondOf(mask.data, mask.w, mask.h, pic.width / pic.height, use), 1 / fps);
    painter.paint(pic, pic.width, pic.height, mask, beyond, DAY, { mirror: false, below, dt: 1 / fps });
    if (show.includes(i)) {
      const c = document.createElement("canvas");
      c.width = canvas.width;
      c.height = canvas.height;
      const g = c.getContext("2d")!;
      const wall = g.createLinearGradient(0, 0, 0, c.height);
      for (const [at, col] of [[0, "#d8ccba"], [0.55, "#cdbfab"], [0.56, "#b4b9a2"], [1, "#8f967f"]] as const) wall.addColorStop(at, col);
      g.fillStyle = wall;
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(canvas, 0, 0);
      await send(`${clip}/${tag}-${String(i).padStart(4, "0")}.png`, await new Promise<Blob>((r) => c.toBlob((b) => r(b!))));
    }
    const gl: WebGL2RenderingContext = painter.gl;
    const { fb, w, h } = painter.lifted;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    const px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const [sw, sh] = [480, Math.round((480 * h) / w)];
    const small = new Uint8Array(sw * sh);
    for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) small[y * sw + x] = px[(Math.floor(((y + 0.5) * h) / sh) * w + Math.floor(((x + 0.5) * w) / sw)) * 4 + 3]!;
    await send(`${clip}/${tag}-${String(i).padStart(4, "0")}.a8`, small);
  }
  painter.destroy();
  return { ms, nobody };
}
(window as any).run = run;
