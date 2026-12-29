// One file with everything for one thing in it: "room", how long the description is, the description, and then the parts
// it describes, one after the other. art/pack.py and art/pieces.py write them.

export interface Packed<H> {
  head: H;
  /** a part, as it lies in the file */
  part(name: string): Uint8Array<ArrayBuffer>;
}

export function unpack<H extends { blobs: Record<string, [number, number]> }>(file: ArrayBuffer): Packed<H> {
  const mark = String.fromCharCode(...new Uint8Array(file, 0, 4));
  if (mark !== "room") throw new Error("this is not one of the room's files");
  const long = new DataView(file).getUint32(4, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 8, long))) as H;
  return {
    head,
    part(name) {
      const [at, n] = head.blobs[name] ?? [0, 0];
      return new Uint8Array(file, 8 + long + at, n);
    },
  };
}

/** It could not be fetched, which may be over in a moment; anything else that goes wrong goes wrong again the next time. */
export class NotFetched extends Error {}

export async function fetchPacked<H extends { blobs: Record<string, [number, number]> }>(url: string): Promise<Packed<H>> {
  let file: ArrayBuffer;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(String(res.status));
    file = await res.arrayBuffer();
  } catch (e) {
    throw new NotFetched(`${url} could not be fetched`, { cause: e });
  }
  return unpack<H>(file);
}

export const inflate = async (bytes: Uint8Array<ArrayBuffer>) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());

/** A picture out of the file, with its numbers just as they were written. */
export const picture = (bytes: Uint8Array<ArrayBuffer>) => createImageBitmap(new Blob([bytes], { type: "image/webp" }), { colorSpaceConversion: "none", premultiplyAlpha: "none" });

/** The same, to read on the processor: four numbers to a pixel. */
export async function numbers(bytes: Uint8Array<ArrayBuffer>): Promise<ImageData> {
  const pic = await picture(bytes);
  const c = document.createElement("canvas");
  c.width = pic.width;
  c.height = pic.height;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(pic, 0, 0);
  pic.close();
  return g.getImageData(0, 0, c.width, c.height);
}
