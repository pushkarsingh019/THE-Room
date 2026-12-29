// The files of the kavads in the room, fetched once and taken apart: for the box on the wall, and for opening it.
import { whole } from "./figure";
import { unpack, type Head, type Part } from "./file";

export interface Kept {
  head: Head;
  parts: Partial<Record<Part, Blob>>;
}
const files = new Map<string, Promise<Kept | null>>();
/** Null when it is not one, or cannot be had just now (then it is asked for again the next time). */
export function fileOf(asset: string): Promise<Kept | null> {
  let f = files.get(asset);
  if (!f) {
    f = fetch(`/assets/${asset}`)
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
      .then(unpack)
      .catch(() => (files.delete(asset), null));
    files.set(asset, f);
  }
  return f;
}
/** One made here need not be fetched again. */
export const keep = (asset: string, file: Blob) => void files.set(asset, unpack(file));

const boxes = new Map<string, Promise<HTMLCanvasElement | null>>();
/** The box shut, cut out of what was round it. */
export function boxOf(asset: string): Promise<HTMLCanvasElement | null> {
  let b = boxes.get(asset);
  if (!b) {
    b = fileOf(asset).then(async (k) => {
      const shut = k?.parts.shut;
      if (!shut) return null;
      const url = URL.createObjectURL(shut);
      const i = new Image();
      i.src = url;
      await i.decode();
      const c = whole(i);
      URL.revokeObjectURL(url);
      return c;
    }).catch(() => null);
    void b.then((c) => c || boxes.delete(asset));
    boxes.set(asset, b);
  }
  return b;
}
