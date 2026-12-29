// Pictures a browser cannot open by itself, chiefly the ones an iPhone takes (HEIC). The computer the room lives on can: it
// makes an ordinary JPEG of one, and nothing leaves that computer for it. Nothing is kept here either: the browser gets
// the JPEG back and adds it like any other picture, which is also what takes out where it was taken.
//
// A Mac has a tool of its own that opens every kind. Elsewhere Bun itself makes the ordinary kinds smaller, and for an
// iPhone's it needs `heif-dec`, which is in the room's container (see Dockerfile).
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LIMITS } from "../shared/doc";

const ON_MAC = process.platform === "darwin";
/** (heif-convert is the older name of heif-dec) */
export const TOOL = (ON_MAC ? ["/usr/bin/sips"] : ["/usr/bin/heif-dec", "/usr/bin/heif-convert"]).find((t) => existsSync(t)) ?? "";
const PATIENCE = 20_000; // milliseconds
/** Longer than this, the browser would only make it smaller again. */
const LONGEST_SIDE = 3000;
/** An iPhone's largest has 49 million dots. A file that claims many more is not one, and opening it could use up the memory. */
const MOST_DOTS = 64_000_000;
const HEIC = new Set(["heic", "heix", "heim", "heis", "hevc", "hevx", "mif1", "msf1"]);

/** Which of these kinds it is, going by what is in it and not by what it is called. */
export function unusualPicture(b: Uint8Array): "heic" | "tiff" | null {
  if (b.length < 16) return null;
  const word = (at: number) => String.fromCharCode(...b.subarray(at, at + 4));
  if (["II*\0", "MM\0*"].includes(word(0))) return "tiff";
  if (word(4) !== "ftyp") return null;
  // the kinds it says it is compatible with are listed after its own
  const end = Math.min(new DataView(b.buffer, b.byteOffset).getUint32(0), b.length, 256);
  for (let at = 8; at + 4 <= end; at += 4) if (at !== 12 && HEIC.has(word(at))) return "heic";
  return null;
}

let last: Promise<unknown> = Promise.resolve();

/** One at a time, each in a folder of its own that is gone afterwards. Null if it cannot be done (here, or at all). */
export function toJpeg(bytes: Uint8Array, kind: string, tool = TOOL, longest = LONGEST_SIDE): Promise<Uint8Array | null> {
  const mine = last.then(() => convert(bytes, kind, tool, longest)).catch(() => null);
  last = mine;
  return mine;
}

/** With what Bun brings. (It knows JPEG, PNG, WebP and GIF everywhere, and fails for any other kind.) */
async function byBun(bytes: Uint8Array, most: number): Promise<Uint8Array | null> {
  const jpeg = await new Bun.Image(bytes, { maxPixels: MOST_DOTS }).resize(most, most, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 90 }).bytes();
  return jpeg.byteLength > LIMITS.pictureBytes ? null : jpeg;
}

async function convert(bytes: Uint8Array, kind: string, tool: string, most: number): Promise<Uint8Array | null> {
  if (bytes.byteLength > LIMITS.pictureBytes) return null;
  if (!ON_MAC && kind !== "heic") return byBun(bytes, most);
  if (!existsSync(tool)) return null;
  const dir = mkdtempSync(join(tmpdir(), "room-picture-"));
  try {
    const from = `in.${kind}`;
    await Bun.write(join(dir, from), bytes);
    const run = async (...args: string[]) => {
      const p = Bun.spawn([tool, ...args], { cwd: dir, env: {}, stdin: "ignore", stdout: "pipe", stderr: "ignore", timeout: PATIENCE, killSignal: "SIGKILL" });
      const said = await new Response(p.stdout).text();
      return (await p.exited) === 0 ? said : null;
    };
    if (!ON_MAC) {
      if ((await run("--quality", "95", from, "out.jpg")) === null) return null;
      // (of a file with several pictures in it, each gets a number)
      const made = ["out.jpg", "out-1.jpg"].map((f) => join(dir, f)).find((f) => existsSync(f));
      return made ? await byBun(await Bun.file(made).bytes(), most) : null;
    }
    const sizes = await run("-g", "pixelWidth", "-g", "pixelHeight", from);
    const longest = Math.max(...[...(sizes ?? "").matchAll(/pixel(?:Width|Height): (\d+)/g)].map((m) => Number(m[1])));
    if (!Number.isFinite(longest) || longest <= 0) return null;
    const smaller = longest > most ? ["-Z", String(most)] : []; // (it would also make a small one bigger)
    if ((await run("-s", "format", "jpeg", "-s", "formatOptions", "90", ...smaller, from, "--out", "out.jpg")) === null) return null;
    const out = Bun.file(join(dir, "out.jpg"));
    if (!(await out.exists()) || out.size > LIMITS.pictureBytes) return null;
    return await out.bytes();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
