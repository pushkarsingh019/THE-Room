// One kavad is one file: a photo that anything can show, and after the end of that photo (where nothing that shows photos
// ever looks) the parts it can be put together from. So it is kept, copied, undone and thrown away like any other photo.
import type { Facts } from "./facts";

const MAGIC = "kavad1\n\0";

export interface FigureFacts {
  aspect: number;
  head: { w: number; x: number; top: number };
  stir: { across: number; down: number; n: number; fps: number; still: number } | null;
}
export interface Head {
  facts: Facts;
  /** how far up the picture of the room the table's edge is */
  edge: number;
  a: FigureFacts | null;
  b: FigureFacts | null;
}
/** The pictures in it: the room, the table (see `halves`), each of the two sitting still and moving, and the box shut. */
export type Part = "wall" | "front" | "still-a" | "still-b" | "stir-a" | "stir-b" | "shut";

export function pack(preview: Blob, head: Head, parts: Partial<Record<Part, Blob>>): Blob {
  const list = Object.entries(parts) as [Part, Blob][];
  const words = new TextEncoder().encode(JSON.stringify({ ...head, parts: list.map(([name, b]) => [name, b.size]) }));
  const foot = new Uint8Array(12);
  new DataView(foot.buffer).setUint32(0, words.length);
  foot.set(new TextEncoder().encode(MAGIC), 4);
  return new Blob([preview, ...list.map(([, b]) => b), words, foot], { type: "image/jpeg" });
}

export async function unpack(file: Blob): Promise<{ head: Head; parts: Partial<Record<Part, Blob>> } | null> {
  if (file.size < 20) return null;
  const foot = new DataView(await file.slice(file.size - 12).arrayBuffer());
  if (new TextDecoder().decode(new Uint8Array(foot.buffer, 4)) !== MAGIC) return null;
  const long = foot.getUint32(0);
  let end = file.size - 12 - long;
  if (end < 0) return null;
  try {
    const { parts: list, ...head } = JSON.parse(await file.slice(end, end + long).text()) as Head & { parts: [Part, number][] };
    const parts: Partial<Record<Part, Blob>> = {};
    for (const [name, size] of [...list].reverse()) parts[name] = file.slice((end -= size), end + size, "image/jpeg");
    return end >= 0 && head.facts?.v === 1 ? { head, parts } : null;
  } catch {
    return null;
  }
}
