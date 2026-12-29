// The line between the room and the small Mac program that talks to Music (see music/ in this project). It is started
// only when it is needed, and it calls back over a socket in the room's own folder, which nobody else can open.
import { chmodSync, existsSync, rmSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Trouble } from "../shared/music";

/** What Music is doing, as the helper last saw it. */
export interface Seen {
  state: "playing" | "paused" | "stopped";
  /** the song's own id in the library, or "" for one that is not in it */
  id: string;
  name: string;
  by: string;
  album: string;
  /** whose album it is: not always whoever plays this song */
  albumBy: string;
  /** the playlist it is being played from, if it is one of the library's */
  list: string;
  secs: number;
  /** how far in it is, in seconds, and when that was looked up */
  pos: number;
  at: number;
  /** it is not running at all */
  shut?: boolean;
}

/** What Music has played, packed twice: well, and small enough for a poor line. */
export interface Heard {
  run: number;
  seq: number;
  at: number;
  good: Uint8Array[];
  thin: Uint8Array[];
}

/** The helper, or Music behind it, says no. */
export class Refusal extends Error {
  constructor(readonly why: Trouble) {
    super(why);
  }
}

export interface HelperOptions {
  /** the app, or (for tests) any program that speaks the same */
  app: string | string[];
  data: string;
  /** the room's clock, which never jumps */
  now: () => number;
  log: (...a: any[]) => void;
  onSeen(s: Seen): void;
  onHeard(h: Heard): void;
  /** Music has been playing for a while and all that came through was silence; and later, when it does come through */
  onSilence(silent: boolean): void;
  /** it is gone, and nobody told it to go */
  onGone(): void;
  /** how long it may take to start, and to answer, in milliseconds (tests are in more of a hurry) */
  patience?: number;
}

/** which way of talking this is, for when a room meets a helper that was built long before it */
const SPEAKS = 1;
const WORDS = 0;
const SOUND = 1;
const PICTURE = 2;
/** Nothing it says is longer than this: a library of a hundred thousand songs is about 15 MB. */
const LONGEST = 64 * 1024 * 1024;

interface Waiting {
  ok(v: any): void;
  no(e: Error): void;
  timer: ReturnType<typeof setTimeout>;
}

export class Helper {
  private server: Server | null = null;
  private socket: Socket | null = null;
  private path = "";
  private pid = 0;
  private starting: Promise<void> | null = null;
  private waiting = new Map<number, Waiting>();
  private last = 0;
  /** the room's clock minus the helper's: both count the same ticks of the same Mac, so it is measured once */
  private ahead = 0;
  private buffer: Buffer[] = [];
  private have = 0;
  /** how much there has to be before it is worth looking at */
  private need = 5;

  constructor(private o: HelperOptions) {}

  get up() {
    return !!this.socket && !this.starting;
  }
  private get patience() {
    return this.o.patience ?? 20_000;
  }

  /** Start it, unless it is there already. */
  ready(): Promise<void> {
    if (this.up) return Promise.resolve();
    return (this.starting ??= this.start().finally(() => (this.starting = null)));
  }

  private async start() {
    const { app } = this.o;
    const command = typeof app === "string" ? [app] : app;
    if (!existsSync(command[0]!)) throw new Refusal("none");
    this.path = join(this.o.data, "music.sock");
    if (this.path.length > 100) this.path = join(tmpdir(), `room-music-${process.pid}.sock`); // (a Mac allows no more)
    rmSync(this.path, { force: true });
    try {
      const called = new Promise<void>((ok, no) => {
        const late = setTimeout(() => no(new Refusal("away")), this.patience);
        const server = (this.server = createServer((s) => {
          server.close(); // one is enough
          clearTimeout(late);
          this.meet(s);
          ok();
        }));
        server.on("error", no);
        server.listen(this.path, () => {
          chmodSync(this.path, 0o600);
          // An app is opened the way a person would open it, and not started as our own child: macOS then takes it for
          // what it is, and asks for leave in its name and not in that of whatever runs the room.
          const how = command[0]!.endsWith(".app") ? ["/usr/bin/open", "-n", "-g", "-j", "-a", command[0]!, "--args"] : command;
          const p = Bun.spawn([...how, "--line", this.path], { stdin: "ignore", stdout: "ignore", stderr: "ignore" });
          void p.exited.then((code) => code && !this.socket && (clearTimeout(late), no(new Refusal("away"))));
        });
      });
      await called;
      const { pid, v } = await this.ask<{ pid: number; v: number }>({ do: "hello" });
      this.pid = pid;
      if (v !== SPEAKS) {
        this.o.log("music: the helper is from another time than this room: run scripts/records.sh again");
        this.kill();
        throw new Refusal("none");
      }
      let quickest = Infinity;
      for (let i = 0; i < 6; i++) {
        const t0 = this.o.now();
        const { host } = await this.ask<{ host: number }>({ do: "clock" });
        const t1 = this.o.now();
        if (t1 - t0 < quickest) [quickest, this.ahead] = [t1 - t0, (t0 + t1) / 2 - host];
      }
    } catch (e) {
      this.putDown();
      throw e instanceof Refusal ? e : new Refusal("away");
    } finally {
      this.server?.close();
      this.server = null;
      rmSync(this.path, { force: true });
    }
  }

  private meet(s: Socket) {
    this.socket = s;
    this.buffer = [];
    this.have = 0;
    this.need = 5;
    s.on("data", (d) => this.take(d as Buffer));
    s.on("error", () => {});
    s.on("close", () => {
      if (this.socket !== s) return; // it was told to go
      this.putDown();
      this.o.onGone();
    });
  }

  private putDown() {
    const s = this.socket;
    this.socket = null;
    s?.destroy();
    for (const w of this.waiting.values()) {
      clearTimeout(w.timer);
      w.no(new Refusal("away"));
    }
    this.waiting.clear();
  }

  /** What arrives, in whatever pieces, cut into whole messages. */
  private take(d: Buffer) {
    this.buffer.push(d);
    this.have += d.length;
    if (this.have < this.need) return; // (a long answer comes in many pieces, which are put together once)
    let all = this.buffer.length > 1 ? Buffer.concat(this.buffer) : this.buffer[0]!;
    this.need = 5;
    while (all.length >= 5) {
      const size = all.readUInt32LE(0);
      if (size > LONGEST) return this.hang("it says things nobody can follow");
      if (all.length < 5 + size) {
        this.need = 5 + size;
        break;
      }
      this.hear(all[4]!, all.subarray(5, 5 + size));
      if (!this.socket) return;
      all = all.subarray(5 + size);
    }
    this.buffer = all.length ? [all] : [];
    this.have = all.length;
  }

  private hear(kind: number, body: Buffer) {
    try {
      if (kind === SOUND) return this.o.onHeard(this.unwrap(body));
      if (kind === PICTURE) return this.answer(body.readUInt32LE(0), new Uint8Array(body.subarray(4)));
      if (kind !== WORDS) return;
      const m = JSON.parse(body.toString("utf8"));
      if (typeof m.re === "number") return m.err ? this.answer(m.re, null, m.err) : this.answer(m.re, m);
      if (m.ev === "seen") return this.o.onSeen(this.seen(m));
      if (m.ev === "silence" || m.ev === "sound") return this.o.onSilence(m.ev === "silence");
      if (m.ev === "log") return this.o.log("music:", String(m.text).slice(0, 400));
    } catch (e) {
      this.o.log("music: could not follow the helper", e);
    }
  }

  seen(m: any): Seen {
    const text = (v: any) => (typeof v === "string" ? v : "");
    const num = (v: any) => (Number.isFinite(v) ? Number(v) : 0);
    return {
      state: m.state === "playing" || m.state === "paused" ? m.state : "stopped",
      id: /^0*$/.test(text(m.id)) ? "" : text(m.id), // (all noughts: that is what every song outside the library has)
      name: text(m.name),
      by: text(m.by),
      album: text(m.album),
      albumBy: text(m.albumBy) || text(m.by),
      list: text(m.list),
      secs: num(m.secs),
      pos: num(m.pos),
      at: num(m.host) + this.ahead,
      ...(m.shut ? { shut: true } : {}),
    };
  }

  private unwrap(b: Buffer): Heard {
    const n = b[16]!;
    const good: Uint8Array[] = [];
    const thin: Uint8Array[] = [];
    let o = 17;
    for (let i = 0; i < n; i++) {
      const [g, t] = [b.readUInt16LE(o), b.readUInt16LE(o + 2)];
      good.push(b.subarray(o + 4, o + 4 + g));
      thin.push(b.subarray(o + 4 + g, o + 4 + g + t));
      o += 4 + g + t;
    }
    if (o !== b.length) throw new Error("sound cut short");
    return { run: b.readUInt32LE(0), seq: b.readUInt32LE(4), at: b.readDoubleLE(8) + this.ahead, good, thin };
  }

  private answer(re: number, v: any, err?: Trouble) {
    const w = this.waiting.get(re);
    if (!w) return;
    this.waiting.delete(re);
    clearTimeout(w.timer);
    if (err) w.no(new Refusal(err));
    else w.ok(v);
  }

  /** Ask it something. It answers one thing at a time, and Music can take a while over a large library. */
  ask<T = any>(what: { do: string } & Record<string, any>, ms = this.patience): Promise<T> {
    const s = this.socket;
    if (!s) return Promise.reject(new Refusal("away"));
    const id = ++this.last;
    return new Promise<T>((ok, no) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        no(new Refusal("away"));
      }, ms);
      this.waiting.set(id, { ok, no, timer });
      s.write(JSON.stringify({ re: id, ...what }) + "\n");
    });
  }

  private hang(why: string) {
    this.o.log("music: hanging up:", why);
    this.socket?.destroy();
  }

  /** It is not needed any more. When the line goes down it stops what it put on, and leaves. */
  bye() {
    this.putDown();
    this.server?.close();
    this.pid = 0;
  }

  /** It has stopped answering: make an end of it, so that Music is not left silenced. */
  kill() {
    const pid = this.pid;
    this.bye();
    if (pid > 1) {
      try {
        process.kill(pid, "SIGKILL");
      } catch {}
    }
  }
}
