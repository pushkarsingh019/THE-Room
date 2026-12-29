// The real client code, twice, against the real server, without a browser: each person has a page of their own
// (window, storage, timers), and a line that can be slow, go dead without a word, or be cut.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startRoom, type RoomConfig } from "../../src/server/room";
import type { UserId } from "../../src/shared/doc";

type Client = typeof import("../../src/client/store") & typeof import("../../src/client/writing");

let bundled: Promise<string> | null = null;
/** The client as one piece of plain script, so that it can be started more than once. */
const clientCode = () =>
  (bundled ??= (async () => {
    const res = await Bun.build({
      entrypoints: [join(import.meta.dir, "client-entry.ts")],
      target: "browser",
      format: "cjs",
      define: { "process.env.NODE_ENV": '"production"' },
    });
    if (!res.success) throw new Error(res.logs.join("\n"));
    return res.outputs[0]!.text();
  })());

export class Line {
  /** milliseconds each message may take, one way */
  delay = 0;
  /** how much of that is luck (0 to 1) */
  luck: () => number = () => 1;
  dead = false;
  /** where new connections really go (for a room that behaves oddly) */
  redirect: string | null = null;
  private open = new Set<LineSocket>();
  private lastUp = 0;
  private lastDown = 0;
  /** Messages stay in order, however long each takes. */
  later(way: "up" | "down", fn: () => void) {
    const now = performance.now();
    const at = Math.max(now + this.delay * this.luck(), way === "up" ? this.lastUp : this.lastDown);
    if (way === "up") this.lastUp = at;
    else this.lastDown = at;
    if (at <= now) fn();
    else setTimeout(fn, at - now);
  }
  add(s: LineSocket) {
    this.open.add(s);
  }
  remove(s: LineSocket) {
    this.open.delete(s);
  }
  /** the page's own connection, to send things over that the page itself would not */
  anyOpen() {
    return [...this.open].find((s) => s.readyState === 1);
  }
  /** Nothing gets through any more, and nobody is told. */
  goDead() {
    this.dead = true;
  }
  /** The line breaks and both ends know it. New connections fail until `mend`. */
  cut() {
    this.dead = true;
    for (const s of [...this.open]) s.broke();
  }
  mend() {
    for (const s of [...this.open]) if (s.stale) s.broke();
    this.dead = false;
  }
}

/** What the page sees as its WebSocket. */
class LineSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  readyState = 0;
  stale = false;
  onopen: any = null;
  onmessage: any = null;
  onclose: any = null;
  onerror: any = null;
  private real: WebSocket | null = null;
  constructor(url: string, headers: Record<string, string>, private line: Line) {
    line.add(this);
    if (line.dead) {
      this.stale = true;
      setTimeout(() => this.broke(), 5);
      return;
    }
    const real = (this.real = new WebSocket(line.redirect ?? url, { headers } as any));
    real.onopen = () => {
      if (this.readyState !== 0) return;
      this.readyState = 1;
      this.onopen?.({});
    };
    real.onmessage = (e) => line.later("down", () => (line.dead ? (this.stale = true) : this.readyState === 1 && this.onmessage?.({ data: String(e.data) })));
    real.onclose = () => !line.dead && this.broke();
  }
  send(text: string) {
    if (this.readyState !== 1) return;
    this.line.later("up", () => {
      if (this.line.dead) this.stale = true;
      else if (this.real?.readyState === 1) this.real.send(text);
    });
  }
  close() {
    this.readyState = 3;
    this.line.remove(this);
    this.real?.close();
  }
  broke() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.line.remove(this);
    this.real?.close();
    this.onclose?.({ code: 1006 });
  }
}

export interface Page extends Client {
  who: UserId;
  line: Line;
  /** fires something at the page, as the browser would */
  fire(on: "window" | "document", type: string, event?: any): void;
  /** how far this device's own clock is off */
  clockOff: { ms: number };
  storage: Map<string, string>;
  /** how often it has started itself again */
  reloads(): number;
  leave(): void;
}

export interface Two {
  room: Awaited<ReturnType<typeof startRoom>>;
  /** the folder the room is kept in */
  data: string;
  base: string;
  a: Page;
  b: Page;
  /** another device (or the same one, opened again with what it had stored) */
  page(who: UserId, opts?: PageOpts): Promise<Page>;
  stop(): Promise<void>;
}

interface PageOpts {
  storage?: Map<string, string>;
  fast?: number;
  /** the time zone this device is in */
  zone?: string;
}

/** `fast` makes the client's timers run that many times quicker. */
export async function twoPeople(cfg: Partial<RoomConfig> = {}, { fast = 1 } = {}): Promise<Two> {
  const dir = mkdtempSync(join(tmpdir(), "room-two-"));
  const room = await startRoom({ data: join(dir, "data"), dist: join(dir, "dist"), port: 0, actPort: 0, quiet: true, build: "test", ...cfg });
  if (!room.members) room.setUp({ a: { name: "Ana" }, b: { name: "Ben" } });
  const base = `http://127.0.0.1:${room.port}`;
  const pages: Page[] = [];
  const page: Two["page"] = async (who, opts = {}) => {
    const p = await openPage(base, who, `room=${room.members![who].key}`, opts.storage ?? new Map(), opts.fast ?? fast, opts.zone);
    pages.push(p);
    return p;
  };
  const a = await page("a");
  const b = await page("b");
  return {
    room,
    data: join(dir, "data"),
    base,
    a,
    b,
    page,
    async stop() {
      for (const p of pages) p.leave();
      await room.stop();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

async function openPage(base: string, who: UserId, cookie: string, storage: Map<string, string>, fast: number, zone?: string): Promise<Page> {
  const line = new Line();
  const clockOff = { ms: 0 };
  const heard = { window: new Map<string, Set<any>>(), document: new Map<string, Set<any>>() };
  const target = (map: Map<string, Set<any>>) => ({
    addEventListener: (t: string, f: any) => void (map.get(t) ?? map.set(t, new Set()).get(t)!).add(f),
    removeEventListener: (t: string, f: any) => void map.get(t)?.delete(f),
  });
  const timers = new Set<any>();
  const localStorage = {
    get length() {
      return storage.size;
    },
    key: (i: number) => [...storage.keys()][i] ?? null,
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, String(v)),
    removeItem: (k: string) => void storage.delete(k),
  };
  const document: any = { ...target(heard.document), visibilityState: "visible", hidden: false, title: "" };
  let reloads = 0;
  const location: any = { protocol: "http:", host: new URL(base).host, search: "", reload: () => void reloads++ };
  const window: any = { ...target(heard.window), innerWidth: 1280, innerHeight: 800, document, location };
  class PageDate extends Date {
    constructor(...a: any[]) {
      super(...((a.length ? a : [PageDate.now()]) as []));
    }
    static now() {
      return Date.now() + clockOff.ms;
    }
  }
  const given: Record<string, any> = {
    window,
    document,
    location,
    localStorage,
    navigator: {},
    matchMedia: () => ({ matches: false }),
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
    Date: PageDate,
    Intl: zone
      ? { ...Intl, DateTimeFormat: Object.assign((...a: any[]) => new Intl.DateTimeFormat(a[0], { timeZone: zone, ...a[1] }), { prototype: Intl.DateTimeFormat.prototype }) }
      : Intl,
    WebSocket: Object.assign(
      function (url: string) {
        return new LineSocket(url, { cookie, origin: base }, line);
      },
      { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 },
    ),
    fetch: async (url: string, init: any = {}) => {
      if (line.dead) throw new TypeError("Failed to fetch");
      return fetch(new URL(url, base), { ...init, headers: { ...init.headers, cookie, origin: base } });
    },
    setTimeout: (f: any, ms = 0, ...rest: any[]) => {
      const t = setTimeout(() => (timers.delete(t), f(...rest)), ms / fast);
      timers.add(t);
      return t;
    },
    clearTimeout: (t: any) => (timers.delete(t), clearTimeout(t)),
    setInterval: (f: any, ms = 0) => {
      const t = setInterval(f, ms / fast);
      timers.add(t);
      return t;
    },
    clearInterval: (t: any) => (timers.delete(t), clearInterval(t)),
  };
  const module = { exports: {} as any };
  new Function("module", "exports", ...Object.keys(given), await clientCode())(module, module.exports, ...Object.values(given));
  const client = module.exports as Client;
  client.connect();
  const page = Object.assign(Object.create(client), {
    who,
    line,
    clockOff,
    storage,
    reloads: () => reloads,
    fire: (on: "window" | "document", type: string, event: any = {}) => [...(heard[on].get(type) ?? [])].forEach((f) => f({ type, ...event })),
    leave() {
      line.delay = 0;
      line.cut();
      for (const t of timers) clearTimeout(t);
      timers.clear();
    },
  }) as Page;
  await until(() => page.get().phase === "in", `${who} is in`);
  return page;
}

export async function until<T>(fn: () => T, what: string, ms = 15_000): Promise<Exclude<T, false | null | undefined>> {
  const start = performance.now();
  for (;;) {
    const v = fn();
    if (v) return v as Exclude<T, false | null | undefined>;
    if (performance.now() - start > ms) throw new Error(`never: ${what}`);
    await Bun.sleep(3);
  }
}

/** A box to write in, as much of one as a note needs, with a person's hands on it. */
export class Hands {
  value: string;
  selectionStart: number;
  selectionEnd: number;
  selectionDirection: "none" = "none";
  scrollTop = 0;
  pen: ReturnType<Client["writeIn"]>;
  constructor(
    readonly page: Page,
    readonly id: string,
  ) {
    this.value = page.get().doc!.objects[id]!.props.text;
    this.selectionStart = this.selectionEnd = this.value.length;
    this.pen = page.writeIn(id, this as any);
  }
  setSelectionRange(start: number, end: number) {
    this.selectionStart = start;
    this.selectionEnd = end;
  }
  caret(at: number) {
    this.setSelectionRange(at, at);
  }
  press(text: string) {
    const at = this.selectionStart + text.length;
    this.value = this.value.slice(0, this.selectionStart) + text + this.value.slice(this.selectionEnd);
    this.caret(at);
    this.pen.typed();
  }
  backspace() {
    if (this.selectionStart === this.selectionEnd) {
      if (!this.selectionStart) return;
      this.selectionStart -= 1;
    }
    this.press("");
  }
  /** Type at a person's speed. */
  async type(text: string, pause: () => number = () => 8) {
    for (const c of text) {
      this.press(c);
      await Bun.sleep(pause());
    }
  }
  /** Select this many characters from here, in the box as it is now. */
  select(text: string) {
    const at = this.value.indexOf(text);
    if (at < 0) throw new Error(`"${text}" is not in "${this.value}"`);
    this.setSelectionRange(at, at + text.length);
  }
}

/** The same luck every time, for a given number. */
export function luck(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0;
    return ((s ^ (s >>> 13)) >>> 0) / 4294967296;
  };
}
