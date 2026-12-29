// What the tests of the record player share: a room with a stand-in for the Mac helper, two people in it, and somebody at
// that Mac.
import { afterAll, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startRoom } from "../../src/server/room";
import { unpack, type Hear, type MusicNow, type Parcel } from "../../src/shared/music";
import type { ToClient } from "../../src/shared/protocol";

const GONE = "the helper is gone";
const ends: (() => Promise<void> | void)[] = [];
afterAll(async () => {
  for (const end of ends.reverse()) await end();
});
// (nobody waits as long as this but a computer that is busy with something else, or slow)
export const until = async <T>(what: string, fn: () => T | Promise<T>, ms = 15_000): Promise<Exclude<T, null | undefined | false>> => {
  const t = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v as any;
    if (Date.now() - t > ms) throw new Error(`waited for: ${what}`);
    await Bun.sleep(10);
  }
};

export async function theRoom(o: { noMusic?: boolean; of?: "a" | "b"; times?: any; apple?: Parameters<typeof startRoom>[0]["apple"]; secs?: number; radio?: boolean; endless?: boolean; log?: string[] } = {}) {
  const data = mkdtempSync(join(tmpdir(), "rec-"));
  ends.push(() => rmSync(data, { recursive: true, force: true }));
  const dist = join(data, "dist");
  for (const d of ["client/fonts", "kit", "activities"]) mkdirSync(join(dist, d), { recursive: true });
  writeFileSync(join(dist, "client/index.html"), "<!doctype html>");
  writeFileSync(join(dist, "client/setup.html"), "<!doctype html>");
  const ctl = join(data, "ctl");
  const app = ["bun", join(import.meta.dir, "fake-music.ts"), "--ctl", ctl, "--secs", String(o.secs ?? 1.2), ...(o.radio ? ["--radio"] : [])];
  const room = await startRoom({ data, dist, port: 0, actPort: 0, quiet: true, ...(o.log ? { log: (...a: any[]) => void o.log!.push(a.join(" ")) } : {}), music: o.noMusic ? undefined : [process.execPath, ...app.slice(1)], musicOf: o.of, apple: { at: "http://127.0.0.1:9/", ...o.apple }, musicTimes: { answer: 3000, begin: 900, empty: 150, ...o.times } });
  ends.push(() => room.stop());
  room.setUp({ a: { name: "Ana" }, b: { name: "Ben" } });
  const base = `http://127.0.0.1:${room.port}`;
  const cookie = { a: `room=${room.members!.a.key}`, b: `room=${room.members!.b.key}` };
  const http = (path: string, who: "a" | "b" = "a") => fetch(base + path, { headers: { cookie: cookie[who] } });

  async function device(who: "a" | "b") {
    const said: MusicNow[] = [];
    let doc: any;
    const ws = new WebSocket(base.replace("http", "ws") + "/ws", { headers: { cookie: cookie[who], origin: base } } as any);
    ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data)) as ToClient;
      if (m.t === "music") said.push(m.m);
      if ((m as any).doc) doc = (m as any).doc;
    };
    await until("in the room", () => said.length);
    const d = {
      said,
      get doc() {
        return doc;
      },
      get now() {
        return said[said.length - 1]!;
      },
      ask: (ask: any) => ws.send(JSON.stringify({ t: "music", ask })),
      ops: (ops: any[]) => ws.send(JSON.stringify({ t: "ops", id: Math.random().toString(36).slice(2), ops })),
      send: (m: any) => ws.send(JSON.stringify(m)),
      needle: (n: string | null, ms?: number) => until(`the needle is ${n}`, () => (d.now.on?.needle ?? null) === n && d.now, ms),
      leave: () => ws.close(),
    };
    ends.push(() => ws.close());
    // (most tests are about one record, and what comes after it would only be in their way: see records-endless.test.ts)
    if (!o.endless && !d.now.ends) d.ask({ do: "endless", on: false }), await until("the record ends", () => d.now.ends);
    return d;
  }
  /** what somebody at the Mac does, and what the room has asked of Music so far */
  const mac = (m: any = {}, tries = 80): ReturnType<typeof tell> => tell(m).catch((e) => (tries && notThere(e, m) ? Bun.sleep(100).then(() => mac(m, tries - 1)) : Promise.reject(e)));
  // (another one may be on its way; and one that is just going still opens its door, and says nothing)
  const notThere = (e: any, m: any) => /^(ENOENT|ECONNREFUSED|ECONNRESET|EPIPE)$/.test(e.code) || (e.message === GONE && !m.die);
  const tell = (m: any) =>
    new Promise<{ pid: number; log: string[]; state: string; song: string; listening: boolean; pos: number; aloud: number }>((ok, no) => {
      const s = connect(ctl, () => s.write(JSON.stringify(m)));
      s.on("data", (d) => (s.end(), ok(JSON.parse(String(d)))));
      s.on("error", no);
      s.on("close", () => no(new Error(GONE)));
      setTimeout(() => no(new Error("the helper does not answer")), 8000).unref(); // (one that goes at that very moment may never say so)
    });
  /** a device that listens; `slow` never says that it got anything */
  async function ear(who: "a" | "b", o: { slow?: boolean; origin?: string; cookie?: string } = {}) {
    const parcels: (Parcel & { came: number })[] = [];
    const said: any[] = [];
    /** what is to be heard, as it is said over this line, and when that came */
    const hear: (Hear & { came: number })[] = [];
    const ws = new WebSocket(base.replace("http", "ws") + "/music", { headers: { cookie: o.cookie ?? cookie[who], origin: o.origin ?? base } } as any);
    ws.binaryType = "arraybuffer";
    ws.onmessage = ({ data }) => {
      if (typeof data === "string") {
        const m = JSON.parse(data);
        return void ("c" in m ? said.push(m) : hear.push({ ...m, came: parcels.length }));
      }
      const p = unpack(data)!;
      parcels.push({ ...p, came: performance.timeOrigin + performance.now() });
      if (!o.slow) ws.send(JSON.stringify({ run: p.run, got: p.seq + p.packets.length - 1 }));
    };
    const opened = await new Promise<boolean>((r) => ((ws.onopen = () => r(true)), (ws.onerror = ws.onclose = () => r(false))));
    ends.push(() => ws.close());
    return { ws, parcels, said, hear, opened };
  }
  const sleeves = async (q: string, who: "a" | "b" = "a") =>
    until("the crate is open", async () => {
      const c = (await (await http(`/api/music/crate?${q}`, who)).json()) as any;
      return c.state !== "looking" && c;
    });
  const one = async (title: string) => (await sleeves("q=" + encodeURIComponent(title))).sleeves[0].id as string;
  /** the sleeve of what Music is playing by itself, as its owner is shown it */
  const now = async (who: "a" | "b" = "a") => (await sleeves("shelf=lately", who)).sleeves.find((s: any) => s.id[0] === "n")?.id as string;
  return { room, base, http, device, mac, ear, sleeves, one, now, data, shut: ctl + ".shut" };
}
export const now = () => performance.timeOrigin + performance.now();
type Room = Awaited<ReturnType<typeof theRoom>>;
type Device = Awaited<ReturnType<Room["device"]>>;
/** the ways in which a record stops before it is over */
export const STOPS: Record<string, (a: Device, b: Device) => void> = {
  "the needle is lifted": (_, b) => b.ask({ do: "lift" }),
  "a film begins": (a) => a.ops([FILM]),
  "everybody leaves": (a, b) => (a.leave(), b.leave()),
};
const FILM = { op: "put", obj: { id: "film", type: "activity", v: 1, x: 100, y: 100, w: 480, h: 300, rot: 0, z: 0, by: "a", at: 0, boxed: null, props: { activity: "video", state: { playing: true } } } };
export const letGoOf = (r: Room) => until("it is let go of", async () => ((await r.mac()).listening ? null : r.mac()));

/** (a whole record takes longer than a test usually may; they all run at once) */
export const it = (name: string, fn: () => Promise<void>) => test.concurrent(name, fn, 60_000);
