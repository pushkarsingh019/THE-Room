// The room server: keeps the room, lets exactly two people in, and passes messages between their devices.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, normalize, sep } from "node:path";
import type { Server, ServerWebSocket } from "bun";
import { applyOp, createRoom, docBytes, LIMITS, ROOM_W, topZ, USER_IDS, type Doc, type Op, type UserId } from "../shared/doc";
import { furnish } from "../shared/pieces";
import { FRAME_MAY, MAX_WS_PAYLOAD_BYTES, type ActivityInfo, type FixItem, type IceServer, type Person, type Presence, type ToClient, type ToServer } from "../shared/protocol";
import { recordPlayer } from "./music";
import type { Ear } from "./music-line";
import { keepAsks } from "./asks";
import { standFree } from "./asks-check";
import { byKey, type Helper } from "./asks-helper";
import { toJpeg, unusualPicture } from "./pictures";
import { Store } from "./store";

export interface RoomConfig {
  data: string;
  dist: string;
  port: number;
  actPort: number;
  host?: string;
  /** Public address of the room, e.g. https://my-mac.example.ts.net:8445 */
  url?: string;
  /** Public address of the activity frame origin, e.g. https://my-mac.example.ts.net:8446 */
  actUrl?: string;
  turnSecret?: string;
  turnUrls?: string[];
  stunUrls?: string[];
  relayOnly?: boolean;
  quiet?: boolean;
  /** where the log goes, for tests */
  log?: (...a: any[]) => void;
  build?: string;
  /** what turns an iPhone's pictures into ordinary ones, for tests (as if this were not a Mac) */
  pictureTool?: string;
  /** the clock, for tests */
  now?: () => number;
  /** the program that lets this room use the Music app (see music/), and whose Mac it is; without it there are no records */
  music?: string | string[];
  musicOf?: UserId;
  /** other servers for the map than OpenStreetMap's, which asks that they can be changed without a new version: where its
   * pictures are ({z}, {x} and {y} in the address), its place finder ("off" for none), and what is written under it */
  map?: { tiles?: string; finder?: string; credit?: string };
  /** the country of the shop that songs outside its library are looked for in, if Music's own account is not to say */
  apple?: Parameters<typeof recordPlayer>[0]["apple"];
  /** how long the record player waits for things, for tests */
  musicTimes?: Parameters<typeof recordPlayer>[0]["times"];
  /** makes the helper that goes by the key one of them has put in, and carries out what is asked for while decorating (see
   * asks-helper.ts); how often it may be asked in a day, and how long it may take */
  helper?: (key: string) => Helper;
  asksADay?: number;
  askPatience?: number;
  /** how often each device is asked whether it is still there, in milliseconds (tests are in more of a hurry) */
  askEvery?: number;
  /** is told which time zone the first of the two is in: whoever made the room (see main.ts) */
  liveBy?: (zone: string) => void;
}

interface Member extends Person {
  key: string;
}

interface Sock {
  user: UserId;
  session: string;
  actOrigin: string;
  /** the open page this is a line to, so that a page coming back takes the place of its own old line */
  page: string | null;
  /** when it came in, and when anything was last heard from it (on a clock that is never put forward or back) */
  since: number;
  heard: number;
  /** the last change this device sent over its old line, not knowing whether it arrived */
  sent: { writer: string; seq: number } | null;
  bootstrapped: boolean;
  opWindowAt: number;
  opWindowCount: number;
  msgWindowAt: number;
  msgWindowCount: number;
  /** this line only carries the sound of the record that is on */
  ear?: Ear;
}

const COOKIE = "room";
const SIGNED_IN_AS_ANOTHER = "Your sign-in changed. Reloading the room.";
const YEAR = 60 * 60 * 24 * 400;
const MAX_SESSIONS_PER_USER = 10;
const ASK_EVERY = 10_000;
const MAX_ASSET_BYTES = LIMITS.pictureBytes;
const MAX_TOTAL_ASSETS_BYTES = 2 * 1024 * 1024 * 1024;
const MAX_FORM_BYTES = 16 * 1024;
const MAX_RTC_BYTES = 64 * 1024;
const MAX_WS_BUFFER_BYTES = 2 * 1024 * 1024;
const MAX_WS_BOOTSTRAP_BYTES = 8 * 1024 * 1024;
const ACT_ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const PERSON_COLORS = ["#ff4d8d", "#2d7ff9", "#16c172", "#c45cff", "#ffb000", "#6c4cf5"];
/** The softer colours people could pick before the poster redesign, and what each has become. */
const WAS: Record<string, string> = { "#e0795c": "#ff4d8d", "#6f9fb8": "#2d7ff9", "#8fae7a": "#16c172", "#c98bb9": "#c45cff", "#d9a441": "#ffb000", "#7d86c9": "#6c4cf5" };

const TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  json: "application/json; charset=utf-8",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  woff2: "font/woff2",
  ico: "image/x-icon",
  txt: "text/plain; charset=utf-8",
};

// The closed door: all that anyone without a key ever sees.
const closed = (says: string) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Private</title>
<body style="margin:0;height:100vh;display:grid;place-content:center;justify-items:center;gap:26px;padding:0 24px;background:#1b1714;color:#e9ddcd;font:500 clamp(19px,3vw,24px)/1.3 'Avenir Next','Helvetica Neue',Arial,sans-serif;text-align:center">
<svg viewBox="0 0 240 330" width="240" height="330" aria-hidden="true"><defs><linearGradient id="w" x1="0" x2="1"><stop offset="0" stop-color="#33261d"/><stop offset=".5" stop-color="#3d2e23"/><stop offset="1" stop-color="#2d2119"/></linearGradient><radialGradient id="g" cx=".5" cy="0" r=".75" fy="0"><stop offset="0" stop-color="#ffc56b" stop-opacity=".75"/><stop offset="1" stop-color="#ffb04a" stop-opacity="0"/></radialGradient></defs><rect x="34" y="8" width="172" height="292" fill="#120e0b"/><rect x="42" y="16" width="156" height="280" fill="url(#w)"/><g fill="none" stroke="#1c140e" stroke-width="3"><rect x="62" y="38" width="116" height="98" rx="2"/><rect x="62" y="160" width="116" height="110" rx="2"/></g><circle cx="182" cy="152" r="6" fill="#c08f45"/><rect x="42" y="296" width="156" height="3.5" fill="#ffd892"/><ellipse cx="120" cy="300" rx="118" ry="28" fill="url(#g)"/></svg>
<p style="margin:0;max-width:23em">${says}</p></body></html>`;
const LOCKED = closed("This is a private place.");
/** Until somebody lives here there is nothing to keep private, and whoever stands at the door is most likely the one who has just built it. */
const EMPTY = closed("This is a private place. If it is yours, open the setup link that the room printed when it started.");
const TAKEN = closed("This room has been set up already. Each of you comes in with your own key.");

function sniffImage(b: Uint8Array): string | null {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return "gif";
  const tag = (o: number, s: string) => [...s].every((c, i) => b[o + i] === c.charCodeAt(0));
  if (tag(0, "RIFF") && tag(8, "WEBP")) return "webp";
  if (tag(4, "ftyp") && (tag(8, "avif") || tag(8, "avis"))) return "avif";
  return null;
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function token(bytes = 24): string {
  return randomBytes(bytes).toString("base64url");
}

function cookieOf(req: Request): string | null {
  const raw = req.headers.get("cookie");
  if (!raw) return null;
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === COOKIE) {
      try {
        return decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

const COMPRESSIBLE = new Set(["html", "js", "css", "json", "svg", "txt"]);
const gzCache = new Map<string, { mtime: number; gz: Uint8Array }>();
const manifestCache = new Map<string, { mtime: number; data: any }>();

function readManifest(path: string): any | null {
  try {
    const st = statSync(path);
    if (!st.isFile()) return null;
    const hit = manifestCache.get(path);
    if (hit && hit.mtime === st.mtimeMs) return hit.data;
    const data = JSON.parse(readFileSync(path, "utf8"));
    if (manifestCache.size > 128) manifestCache.clear();
    manifestCache.set(path, { mtime: st.mtimeMs, data });
    return data;
  } catch {
    return null;
  }
}

/** The room's icon. Browsers fetch it without a cookie when they install the room, so these files, and only these, are for anyone. */
const ICONS = new Set(["/icon.svg", "/icon-180.png", "/icon-192.png", "/icon-512.png", "/icon-512-whole.png"]);

/**
 * Does this browser give an installed app cookies of its own? Apple's do: the app starts with a copy of Safari's, and
 * from then on it is by itself. In every other browser the installed app is the same browser with the same cookies.
 */
function appStandsAlone(req: Request): boolean {
  const ua = req.headers.get("user-agent") ?? "";
  return /\((Macintosh|iPhone|iPad|iPod)[^)]*\) AppleWebKit\//.test(ua) && !/Chrom(e|ium)\//.test(ua);
}

/** Serve a file from inside `root`, refusing anything that tries to climb out of it. */
function fileFrom(root: string, rel: string, headers: Record<string, string> = {}, req?: Request): Response | null {
  const clean = normalize(rel).replace(/^([/\\])+/, "");
  if (clean.startsWith("..") || clean.includes(`..${sep}`) || clean.includes("\0")) return null;
  const path = join(root, clean);
  if (!path.startsWith(root + sep) && path !== root) return null;
  let st;
  try {
    st = statSync(path);
  } catch {
    return null;
  }
  if (!st.isFile()) return null;
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  const baseHeaders: Record<string, string> = { "content-type": TYPES[ext] ?? "application/octet-stream", "x-content-type-options": "nosniff", ...headers };
  if (COMPRESSIBLE.has(ext) && st.size >= 1024 && st.size <= 4 * 1024 * 1024 && req?.headers.get("accept-encoding")?.includes("gzip")) {
    let hit = gzCache.get(path);
    if (!hit || hit.mtime !== st.mtimeMs) {
      const gz = Bun.gzipSync(readFileSync(path));
      if (gzCache.size > 128) gzCache.clear();
      hit = { mtime: st.mtimeMs, gz };
      gzCache.set(path, hit);
    }
    return new Response(hit.gz as any, {
      headers: { ...baseHeaders, "content-encoding": "gzip", vary: "Accept-Encoding" },
    });
  }
  return new Response(Bun.file(path), { headers: baseHeaders });
}

export async function startRoom(cfg: RoomConfig) {
  const log = cfg.log ?? ((...a: any[]) => {
    if (!cfg.quiet) console.log(new Date().toISOString(), ...a);
  });
  const clock = cfg.now ?? Date.now;
  const store = new Store(cfg.data);
  const build = cfg.build ?? (existsSync(join(cfg.dist, "build.txt")) ? readFileSync(join(cfg.dist, "build.txt"), "utf8").trim() : "dev");
  const clientDir = join(cfg.dist, "client");
  const builtinActivities = join(cfg.dist, "activities");
  const ownActivities = join(cfg.data, "activities");

  let members = store.getJSON<Record<UserId, Member>>("members");
  if (members?.a.tz) cfg.liveBy?.(members.a.tz);
  if (members) store.keepOldShape();
  let doc: Doc | null = members ? store.loadDoc() : null;
  let roomId = store.get("roomId");
  if (!roomId) {
    roomId = token(12);
    store.set("roomId", roomId);
  }
  let rev = 0;
  let setupToken: string | null = null;
  let reservedUploadBytes = 0;
  const relayOnly = cfg.relayOnly ?? !!(cfg.turnUrls?.length && !cfg.stunUrls?.length);
  if (doc) store.drainPendingDeletes(doc, clock());
  // (a room from before its furniture could be moved, or from before the record player was small)
  const furnished = doc && furnish(doc, clock(), standFree);
  if (furnished && furnished !== doc) {
    try {
      if (!doc!.furnished) store.keepUnfurnished();
      store.commitMutation(furnished, clock());
      doc = furnished;
    } catch (e) {
      console.error("the room could not be furnished yet", e); // (a full disk: it is tried again the next time)
    }
  }

  const socks = new Map<string, ServerWebSocket<Sock>>();
  const presence = new Map<string, Presence>();

  // ------------------------------------------------------------ addresses

  const localOrigins = () => [`http://localhost:${cfg.port}`, `http://127.0.0.1:${cfg.port}`];

  function baseUrl(req: Request): string {
    if (cfg.url) return cfg.url.replace(/\/$/, "");
    const u = new URL(req.url);
    const host = req.headers.get("host") ?? `${u.hostname}:${cfg.port}`;
    return `${u.protocol}//${host}`;
  }

  function actOrigin(req: Request): string {
    if (cfg.actUrl) return cfg.actUrl.replace(/\/$/, "");
    const u = new URL(baseUrl(req));
    return `${u.protocol}//${u.hostname}:${cfg.actPort}`;
  }

  /** A request that changes something must come from the room's own page, never from an activity frame or another site. */
  function sameOrigin(req: Request): boolean {
    const origin = req.headers.get("origin");
    if (!origin) return false;
    // In configured deployments, trust only the configured public origin (no localhost fallback).
    if (cfg.url) return origin === new URL(cfg.url).origin;
    if (localOrigins().includes(origin)) return true;
    try {
      const o = new URL(origin);
      const reqUrl = new URL(req.url);
      const host = req.headers.get("host") ?? reqUrl.host;
      return o.protocol === reqUrl.protocol && o.host === host;
    } catch {
      return false;
    }
  }

  /** A room that was told its address does nothing for a page at another one. Whoever runs it reads here why, once for each address. */
  const elsewhere = new Set<string>();
  function notHere(req: Request) {
    const at = req.headers.get("origin")?.slice(0, 200);
    if (!cfg.url || !at || elsewhere.has(at) || elsewhere.size >= 20) return;
    elsewhere.add(at);
    log(`a page at ${at} was turned away: this room was told that its address is ${new URL(cfg.url).origin} (ROOM_URL)`);
  }

  function setCookie(req: Request, key: string): string {
    const secure = cfg.url ? new URL(cfg.url).protocol === "https:" : new URL(req.url).protocol === "https:";
    return `${COOKIE}=${encodeURIComponent(key)}; Path=/; Max-Age=${YEAR}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
  }

  function whoIs(req: Request): Member | null {
    if (!members) return null;
    const key = cookieOf(req);
    if (!key) return null;
    for (const id of USER_IDS) if (safeEqual(members[id].key, key)) return members[id];
    return null;
  }

  /**
   * Safari 27 sends the cookie when it reads the manifest, but a newer build of its engine was seen not to. So the page
   * it gets also says who is asking: a pass made from the person's key, good for an hour or two. Safari reads the
   * manifest as the page loads, so that is plenty, and a copy of the page that ends up somewhere else later opens nothing.
   */
  const appPass = (m: Member, hoursAgo = 0) =>
    createHmac("sha256", m.key).update(`app ${Math.floor(clock() / 3_600_000) - hoursAgo}`).digest("base64url");
  function whoseAppPass(url: URL): Member | null {
    const pass = url.searchParams.get("pass");
    if (!members || !pass) return null;
    for (const id of USER_IDS) for (const ago of [0, 1]) if (safeEqual(appPass(members[id], ago), pass)) return members[id];
    return null;
  }

  function people(): Record<UserId, Person> {
    const { a, b } = members!;
    const one = (m: Member): Person => ({ id: m.id, name: m.name, color: WAS[m.color] ?? m.color, ...(m.tz ? { tz: m.tz } : {}) });
    return { a: one(a), b: one(b) };
  }

  // ------------------------------------------------------------ first-time setup

  if (!members) {
    setupToken = store.get("setupToken") ?? token(18);
    store.set("setupToken", setupToken);
    const link = `${(cfg.url ?? `http://localhost:${cfg.port}`).replace(/\/$/, "")}/setup?k=${setupToken}`;
    writeFileSync(join(cfg.data, "setup-link.txt"), link + "\n");
  }

  function setUp(input: any): Record<UserId, Member> | string {
    const name = (v: any) => (typeof v === "string" ? v.trim().slice(0, 40) : "");
    const color = (v: any, fallback: string) => (typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : fallback);
    const an = name(input?.a?.name);
    const bn = name(input?.b?.name);
    if (!an || !bn) return "Both names are needed.";
    const made: Record<UserId, Member> = {
      a: { id: "a", name: an, color: color(input?.a?.color, PERSON_COLORS[0]!), key: token() },
      b: { id: "b", name: bn, color: color(input?.b?.color, PERSON_COLORS[1]!), key: token() },
    };
    const now = clock();
    const roomName = name(input?.room) || `${an} & ${bn}`;
    // (without the Music app of a Mac there is nothing to play, and a record player that never plays is not a present)
    const freshDoc = furnish(createRoom(roomName, { a: an, b: bn }, now), now, undefined, cfg.music ? [] : ["record-player", "record-sleeve"]);
    store.commitSetup(made, freshDoc, now);
    doc = freshDoc;
    members = made;
    rev += 1;
    setupToken = null;
    try {
      writeFileSync(join(cfg.data, "setup-link.txt"), "The room has been set up.\n");
    } catch {}
    log("room set up for", an, "and", bn);
    return made;
  }

  // ------------------------------------------------------------ saving

  function saveNow() {
    if (doc) {
      try {
        store.saveDoc(doc, clock());
      } catch (e) {
        log("save failed", e);
      }
    }
  }

  let lastBackupDay = "";
  function backupIfNeeded() {
    const day = new Date(clock()).toDateString();
    if (day === lastBackupDay || !doc) return;
    try {
      saveNow();
      store.drainPendingDeletes(doc);
      store.backup(clock());
      lastBackupDay = day;
      void store.forgetErased(); // whatever was left undone
    } catch (e) {
      log("backup failed", e);
    }
  }
  const backupTimer = setInterval(() => {
    backupIfNeeded();
    freshPasses(); // a room left open for days can still start a call
  }, 60 * 60 * 1000);
  // Sweep expired unclaimed uploads, deferred asset deletions, and crash-orphaned upload files on startup and every 15 minutes
  store.reconcileAssetsOnDisk(doc, clock());
  const sweepTimer = setInterval(() => {
    if (doc) store.drainPendingDeletes(doc, clock());
    store.reconcileAssetsOnDisk(doc, clock());
  }, 15 * 60 * 1000);
  backupIfNeeded();

  // ------------------------------------------------------------ activities

  function activities(): ActivityInfo[] {
    const out = new Map<string, ActivityInfo>();
    for (const root of [builtinActivities, ownActivities]) {
      if (!existsSync(root)) continue;
      for (const id of readdirSync(root).sort()) {
        const manifest = join(root, id, "manifest.json");
        if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(id)) {
          if (existsSync(manifest)) log("skipping an activity whose folder is not named in small letters, digits and hyphens:", id);
          continue;
        }
        if (!existsSync(join(root, id, "index.html"))) continue;
        const m = readManifest(manifest);
        if (!m) {
          if (existsSync(manifest)) log("skipping activity with a broken manifest:", id);
          continue;
        }
        out.set(id, {
          id,
          name: String(m.name ?? id).slice(0, 40),
          icon: String(m.icon ?? "✦").slice(0, 8),
          w: Number(m.w) > 0 ? Number(m.w) : 420,
          h: Number(m.h) > 0 ? Number(m.h) : 420,
          single: m.single !== false,
          allow: Array.isArray(m.allow) ? FRAME_MAY.filter((what) => m.allow.includes(what)) : [],
        });
      }
    }
    return [...out.values()];
  }

  function activityRoot(id: string): { root: string; builtin: boolean } | null {
    // a couple's own activities win over built-in ones of the same name
    if (existsSync(join(ownActivities, id, "manifest.json"))) return { root: join(ownActivities, id), builtin: false };
    if (existsSync(join(builtinActivities, id, "manifest.json"))) return { root: join(builtinActivities, id), builtin: true };
    return null;
  }

  function activityCsp(root: string, req: Request): string {
    const net: Record<string, string[]> = { ...(readManifest(join(root, "manifest.json"))?.net ?? {}) };
    if (root === join(builtinActivities, "map")) {
      if (cfg.map?.tiles) net.img = [new URL(cfg.map.tiles.replace("{s}", "*")).origin]; // (some have theirs at a., b. and c.)
      if (cfg.map?.finder) net.connect = cfg.map.finder === "off" ? [] : [new URL(cfg.map.finder).origin];
    }
    const list = (k: string) =>
      (Array.isArray(net[k]) ? net[k]! : []).filter((s) => typeof s === "string" && /^https:\/\/[a-z0-9.*-]+(:\d+)?$/i.test(s)).join(" ");
    // only the room itself may show an activity
    const here = new URL(baseUrl(req));
    const roomOrigin = cfg.url ? new URL(cfg.url).origin : `${here.protocol}//${here.hostname}:${cfg.port}`;
    const ancestors = cfg.url ? roomOrigin : [...new Set([roomOrigin, ...localOrigins()])].join(" ");
    return [
      "default-src 'none'",
      `script-src 'self' 'unsafe-inline' ${list("script")}`,
      "style-src 'self' 'unsafe-inline'",
      `img-src 'self' data: blob: ${list("img")}`,
      "font-src 'self' data:",
      `media-src 'self' data: blob: ${list("media")}`,
      `frame-src ${list("frame") || "'none'"}`,
      `connect-src 'self' ${list("connect")}`, // its own files; the room itself is at another address
      "form-action 'none'",
      "base-uri 'none'",
      `frame-ancestors ${ancestors}`,
    ].join("; ");
  }

  // ------------------------------------------------------------ the call relay

  function iceServers(session: string): IceServer[] {
    const out: IceServer[] = [];
    if (cfg.stunUrls?.length) out.push({ urls: cfg.stunUrls });
    if (cfg.turnSecret && cfg.turnUrls?.length) {
      const username = `${Math.floor(Date.now() / 1000) + 24 * 3600}:${session}`;
      const credential = createHmac("sha1", cfg.turnSecret).update(username).digest("base64");
      out.push({ urls: cfg.turnUrls, username, credential });
    }
    return out;
  }

  /** The relay's passes last a day; a device that has been in the room longer gets new ones before it needs them. */
  function freshPasses(except?: string) {
    if (!cfg.turnSecret || !cfg.turnUrls?.length) return;
    for (const [session, ws] of socks) if (session !== except) send(ws, { t: "ice", ice: iceServers(session) });
  }

  // ------------------------------------------------------------ talking to browsers

  function deliver(ws: ServerWebSocket<Sock>, text: string, durable = false, bootstrap = false) {
    try {
      const res = ws.send(text);
      const buffered = (ws as any).getBufferedAmount?.() ?? 0;
      // Keep the generous bootstrap threshold until the initial `welcome` frame drains below steady-state limit.
      if (!ws.data.bootstrapped && !bootstrap && buffered <= MAX_WS_BUFFER_BYTES) ws.data.bootstrapped = true;
      const limit = bootstrap || !ws.data.bootstrapped ? MAX_WS_BOOTSTRAP_BYTES : MAX_WS_BUFFER_BYTES;
      if ((durable && res === 0) || buffered > limit) {
        try {
          ws.close(1008, "backpressure");
        } catch {}
      }
    } catch {}
  }

  function send(ws: ServerWebSocket<Sock>, msg: ToClient, durable = false, bootstrap = false) {
    deliver(ws, JSON.stringify(msg), durable, bootstrap);
  }
  /** A picture of the two of them: how long they have to look nice (in milliseconds), and how soon there can be another. */
  const POSE_IN = 3900;
  const POSE_EVERY = 7000;
  let posedAt = 0;

  function broadcast(msg: ToClient, except?: string, durable = false) {
    const text = JSON.stringify(msg);
    for (const [session, ws] of socks) {
      if (session === except) continue;
      deliver(ws, text, durable);
    }
  }

  const music = recordPlayer({
    app: cfg.music,
    of: cfg.musicOf,
    apple: cfg.apple,
    data: cfg.data,
    doc: () => doc,
    here: () => socks.size,
    talking: () => new Set([...presence.values()].map((p) => p.user)).size > 1 && [...presence.values()].some((p) => p.mic || p.cam),
    tell: (m) => broadcast({ t: "music", m }),
    log,
    times: cfg.musicTimes,
  });

  function isSingletonActivity(actId: string): boolean {
    if (!ACT_ID_RE.test(actId)) return false;
    const found = activityRoot(actId);
    if (!found) return false;
    const m = readManifest(join(found.root, "manifest.json"));
    return m ? m.single !== false : false;
  }

  function rewriteOpId(op: Op, remaps: Map<string, string>): Op {
    if (!remaps.size) return op;
    if ((op.op === "patch" || op.op === "erase") && typeof op.id === "string") {
      const mapped = remaps.get(op.id);
      if (mapped) return { ...op, id: mapped };
    }
    return op;
  }

  function handleOps(ws: ServerWebSocket<Sock>, ops: Op[], cid?: string, writer?: string, seq?: number) {
    if (!doc || !Array.isArray(ops) || ops.length > 200) return;
    const now = clock();
    // Per-socket mutation rate limit (generous for 60Hz dragging, stops abusive loops). Not measured by the Mac's own
    // clock: when that is put back, the second would not end
    const tick = performance.now();
    if (tick - ws.data.opWindowAt > 1000) {
      ws.data.opWindowAt = tick;
      ws.data.opWindowCount = 0;
    }
    ws.data.opWindowCount += 1;
    if (ws.data.opWindowCount > 120) return;

    const cleanCid = typeof cid === "string" && /^[a-zA-Z0-9_:-]{4,96}$/.test(cid) ? cid : undefined;
    const cleanWriter = typeof writer === "string" && /^[a-zA-Z0-9_-]{4,48}$/.test(writer) ? writer : undefined;
    const cleanSeq = typeof seq === "number" && Number.isInteger(seq) && seq > 0 && seq <= Number.MAX_SAFE_INTEGER ? seq : undefined;
    const dedupHash = cleanCid || cleanWriter ? createHash("sha256").update(JSON.stringify(ops)).digest("hex").slice(0, 32) : undefined;

    if (dedupHash) {
      const dedup = store.checkDedup(ws.data.user, { cid: cleanCid, writer: cleanWriter, seq: cleanSeq, hash: dedupHash });
      if (dedup.status === "duplicate") {
        if (cleanCid) {
          send(
            ws,
            { t: "ack", cid: cleanCid, rev, ops: [], now, changed: false, duplicate: true, ...(dedup.remaps ? { remaps: dedup.remaps } : {}) },
            true,
          );
        }
        return;
      }
      if (dedup.status === "conflict") {
        // Reusing a CID/seq with different payload is invalid: close to force clean resync.
        try {
          ws.close(1008, "cid conflict");
        } catch {}
        return;
      }
    }

    let nextDoc = doc;
    let curBytes = docBytes(doc);
    const accepted: Op[] = [];
    const hardFixIds = new Set<string>();
    const softFixIds = new Set<string>();
    const remaps = new Map<string, string>();
    const erasedIds: string[] = [];
    let erasedSince = Infinity;
    const deletedAssets: string[] = [];
    const claimedAssets: string[] = [];

    // Enforce aggregate serialized document size per op, always permitting size-reducing operations on oversized documents.
    const fitsDocQuota = (candidate: Doc): { ok: boolean; bytes: number } => {
      const nextBytes = docBytes(candidate);
      return { ok: nextBytes <= LIMITS.maxDocBytes || nextBytes <= curBytes, bytes: nextBytes };
    };

    for (const rawOp of ops) {
      if (!rawOp || typeof rawOp !== "object") continue;
      const op = rewriteOpId(rawOp, remaps);

      // Validate photo asset existence and ownership before accepting a new photo object
      if (op.op === "put" && op.obj?.type === "photo") {
        const asset = op.obj.props?.asset;
        if (typeof asset !== "string" || !/^[a-z0-9]{8,40}\.[a-z0-9]{2,5}$/.test(asset) || !store.canUseAsset(asset, ws.data.user)) {
          if (typeof op.obj.id === "string") hardFixIds.add(op.obj.id);
          continue;
        }
      }

      // Singleton activity deduplication: if two devices create the same singleton simultaneously, merge onto the canonical one.
      if (op.op === "put" && op.obj?.type === "activity" && typeof op.obj.props?.activity === "string" && isSingletonActivity(op.obj.props.activity)) {
        const existing = Object.values(nextDoc.objects).find((o) => o.type === "activity" && o.props.activity === op.obj.props.activity);
        if (existing) {
          const patchOp: Op = {
            op: "patch",
            id: existing.id,
            set: { boxed: null, z: topZ(nextDoc) + 1 },
            ...(op.obj.props.state && typeof op.obj.props.state === "object" && !Array.isArray(op.obj.props.state) && Object.keys(op.obj.props.state).length
              ? { state: op.obj.props.state }
              : {}),
          };
          const merged = applyOp(nextDoc, patchOp, ws.data.user, now);
          if (merged.ok) {
            const q = fitsDocQuota(merged.doc);
            if (q.ok) {
              nextDoc = merged.doc;
              curBytes = q.bytes;
              accepted.push(patchOp);
            }
          }
          if (typeof op.obj.id === "string" && op.obj.id !== existing.id) {
            remaps.set(op.obj.id, existing.id);
            hardFixIds.add(op.obj.id);
          }
          hardFixIds.add(existing.id);
          continue;
        }
      }

      const before = nextDoc;
      const res = applyOp(nextDoc, op, ws.data.user, now);
      if (res.ok && op.op === "put") {
        const q = fitsDocQuota(res.doc);
        if (!q.ok) {
          if (typeof op.obj?.id === "string") hardFixIds.add(op.obj.id);
          continue;
        }
        nextDoc = res.doc;
        curBytes = q.bytes;
        const placedObj = nextDoc.objects[op.obj.id]!;
        accepted.push({ op: "put", obj: placedObj });
        softFixIds.add(placedObj.id);
        if (placedObj.type === "photo" && typeof placedObj.props?.asset === "string") claimedAssets.push(placedObj.props.asset);
        continue;
      }
      if (!res.ok) {
        for (const id of res.touched) hardFixIds.add(id);
        continue;
      }
      if (res.doc === before) continue; // True no-op: do not record as a mutation or bump revision
      const q = fitsDocQuota(res.doc);
      if (!q.ok) {
        if ((op.op === "patch" || op.op === "erase") && typeof op.id === "string") hardFixIds.add(op.id);
        continue;
      }
      nextDoc = res.doc;
      curBytes = q.bytes;
      for (const id of res.touched) hardFixIds.add(id);
      if (op.op === "erase") {
        const gone = before.objects[op.id];
        if (gone) {
          accepted.push(op);
          erasedIds.push(op.id);
          erasedSince = Math.min(erasedSince, gone.at);
          const asset = gone.type === "photo" ? gone.props?.asset : null;
          if (asset) deletedAssets.push(asset);
        }
      } else if (op.op === "patch" && op.baseText !== undefined) {
        // what two people wrote was put together above: everybody is told how the note reads now, and need not work it out
        accepted.push({ ...op, baseText: undefined, props: { ...op.props, text: nextDoc.objects[op.id]!.props.text } });
      } else {
        accepted.push(op);
      }
    }

    const docChanged = nextDoc !== doc;
    const remapObj = remaps.size ? Object.fromEntries(remaps) : undefined;
    if (docChanged || cleanCid || cleanWriter) {
      try {
        store.commitMutation(nextDoc, now, {
          erasedIds,
          erasedSince,
          deletedAssets,
          claimedAssets,
          member: ws.data.user,
          dedupCid: cleanCid,
          dedupHash,
          writer: cleanWriter,
          seq: cleanSeq,
          remaps: remapObj,
        });
      } catch (e) {
        log("commit failed", e);
        // The device keeps the change and tries again. Hanging up on it would end the call for something that has
        // nothing to do with the call.
        if (cleanCid) return send(ws, { t: "unsaved", cid: cleanCid }, true);
        try {
          ws.close(1011, "storage error");
        } catch {}
        return;
      }
      if (docChanged) {
        doc = nextDoc;
        rev += 1;
        music.look();
      }
    }

    // Derive every correction from the FINAL committed document (never intermediate states).
    const fixList: FixItem[] = [];
    for (const id of hardFixIds) fixList.push({ id, obj: doc.objects[id] ?? null });
    for (const id of softFixIds) if (!hardFixIds.has(id) && doc.objects[id]) fixList.push({ id, obj: doc.objects[id]!, soft: true });

    if (cleanCid) {
      send(
        ws,
        {
          t: "ack",
          cid: cleanCid,
          rev,
          ops: accepted,
          now,
          changed: docChanged,
          ...(fixList.length ? { fixes: fixList } : {}),
          ...(remapObj ? { remaps: remapObj } : {}),
        },
        true,
      );
    } else {
      for (const f of fixList) send(ws, { t: "fix", ...f }, true);
    }
    if (accepted.length) {
      broadcast({ t: "ops", ops: accepted, by: ws.data.user, session: ws.data.session, now, rev }, ws.data.session, true);
    }
    // Post-commit best-effort asset cleanup runs strictly AFTER state publication, ack, and broadcast.
    if (deletedAssets.length) store.drainPendingDeletes(doc, now);
    if (erasedIds.length) {
      asks.tellAgain();
      setTimeout(() => void store.forgetErased(), 0);
    }
  }

  /** What was asked for in words: all of it at once or none of it, kept together with what `also` writes, and shown to everybody. */
  function changeFor(by: UserId, ops: Op[], also: (before: Doc, after: Doc) => void): boolean {
    if (!doc) return false;
    const now = clock();
    const before = doc;
    let after = doc;
    const accepted: Op[] = [];
    for (const op of ops) {
      const res = applyOp(after, op, by, now);
      if (!res.ok || res.doc === after) continue;
      after = res.doc;
      accepted.push(op.op === "put" ? { op: "put", obj: after.objects[op.obj.id]! } : op);
    }
    if (docBytes(after) > LIMITS.maxDocBytes && docBytes(after) > docBytes(before)) return false;
    try {
      store.db.transaction(() => {
        store.commitMutation(after, now);
        also(before, after);
      })();
    } catch (e) {
      log("commit failed", e);
      return false;
    }
    if (after === before) return true;
    doc = after;
    rev += 1;
    music.look();
    broadcast({ t: "ops", ops: accepted, by, session: "", now, rev }, undefined, true);
    return true;
  }

  const asks = keepAsks({
    store,
    helper: cfg.helper ?? ((key) => byKey(key)),
    aDay: cfg.asksADay ?? 40,
    patience: cfg.askPatience ?? 60_000,
    doc: () => doc,
    around: () => {
      const { a, b } = people();
      return { colours: { a: a.color, b: b.color }, names: { a: a.name, b: b.name }, activities: activities() };
    },
    change: changeFor,
    tell: (msg) => broadcast(msg, undefined, true),
    log,
    now: clock,
  });

  function handlePresence(ws: ServerWebSocket<Sock>, p: any) {
    const cur = presence.get(ws.data.session);
    if (!cur || !p || typeof p !== "object") return;
    const n = (v: any) => typeof v === "number" && Number.isFinite(v);
    if ("cursor" in p) cur.cursor = p.cursor && n(p.cursor.x) && n(p.cursor.y) ? { x: p.cursor.x, y: p.cursor.y } : null;
    if ("view" in p) cur.view = p.view && n(p.view.cx) && n(p.view.cy) && n(p.view.w) && n(p.view.h) ? { cx: p.view.cx, cy: p.view.cy, w: p.view.w, h: p.view.h } : null;
    if ("focus" in p) cur.focus = typeof p.focus === "string" ? p.focus.slice(0, 48) : null;
    if ("place" in p) cur.place = n(p.place) ? Math.min(ROOM_W, Math.max(0, p.place)) : null;
    if ("way" in p) cur.way = !!p.way;
    if ("show" in p) cur.show = typeof p.show === "string" ? p.show.slice(0, 48) : null;
    for (const k of ["cam", "mic", "seat", "plain", "hand", "typing", "touch"] as const) if (k in p) cur[k] = !!p[k];
    broadcast({ t: "peer", p: cur }, ws.data.session);
  }

  /** Remember which time zone a person is in, so the other can see what hour it is for them. */
  function handleZone(ws: ServerWebSocket<Sock>, tz: unknown) {
    if (!members || typeof tz !== "string" || tz.length > 64 || !/^[A-Za-z0-9_+\-/]+$/.test(tz)) return;
    try {
      new Intl.DateTimeFormat("en", { timeZone: tz });
    } catch {
      return;
    }
    const m = members[ws.data.user];
    if (m.tz === tz) return;
    m.tz = tz;
    if (m.id === "a") cfg.liveBy?.(tz);
    try {
      // (a new link that was made a moment ago must not be written over with the old one)
      store.db
        .transaction(() => {
          newLinks();
          store.set("members", JSON.stringify(members));
        })
        .immediate();
    } catch (e) {
      log("zone not saved", e);
    }
    broadcast({ t: "people", people: people() });
  }

  /**
   * `links new` gives somebody another private link while the room is running (see links.ts), and nobody has to stop the
   * room for it. From then on the old one opens nothing, and whoever is in the room by it is out.
   */
  function newLinks() {
    const kept = store.getJSON<Record<UserId, Member>>("members");
    if (!members || !kept) return;
    for (const id of USER_IDS) {
      if (kept[id].key === members[id].key) continue;
      members[id].key = kept[id].key;
      log("a new link for", members[id].name);
      for (const ws of [...socks.values()]) if (ws.data.user === id) drop(ws);
      music.ears.putOut(id);
    }
  }

  /** The day a moment belongs to. An evening that runs past midnight still counts as that evening. */
  const dayOf = (t: number) => {
    const d = new Date(t - 4 * 3600 * 1000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };

  /** When both people are in the room at once, the room remembers the day. */
  function noticeTogether() {
    if (!doc) return;
    const both = USER_IDS.map((u) => [...socks.values()].map((ws) => ws.data).filter((d) => d.user === u));
    if (both.some((devices) => !devices.length)) return;
    // A lamp is for good. So not on the strength of a device that has gone without a word: each of them must have been
    // heard from since the other came in, and it is that moment that counts.
    const came = Math.max(...both.map((devices) => Math.min(...devices.map((d) => d.since))));
    const heard = Math.min(...both.map((devices) => Math.max(...devices.map((d) => d.heard))));
    if (heard < came) return;
    const now = clock();
    const op: Op = { op: "together", day: dayOf(now - (performance.now() - heard)) };
    const res = applyOp(doc, op, "room", now);
    if (!res.ok || res.doc === doc) return;
    try {
      store.commitMutation(res.doc, now);
    } catch (e) {
      log("together save failed", e);
      return;
    }
    doc = res.doc;
    rev += 1;
    broadcast({ t: "ops", ops: [op], by: "room", session: "", now, rev }, undefined, true);
  }

  // A device is in the room for as long as something is heard from it. What is sent to it proves nothing: a laptop that
  // was shut goes on being sent to. So each is asked every few seconds; browsers answer by themselves, even in a
  // background tab, and one that has not answered three times running has gone.
  const askEvery = cfg.askEvery ?? ASK_EVERY;
  const askTimer = setInterval(() => {
    try {
      newLinks();
    } catch (e) {
      log("could not look for new links", e);
    }
    for (const ws of [...socks.values()]) {
      if (performance.now() - ws.data.heard > askEvery * 3.5) drop(ws);
      else ws.ping();
    }
    noticeTogether(); // still here together when a new day began
  }, askEvery);

  /** This device is out of the room. */
  function leave(ws: ServerWebSocket<Sock>) {
    const { session, user } = ws.data;
    if (socks.get(session) !== ws) return; // that was known already
    socks.delete(session);
    presence.delete(session);
    broadcast({ t: "gone", session });
    music.count();
    log("out:", members?.[user].name);
  }

  /** Hang up on a device that cannot be expected to hang up itself. */
  function drop(ws: ServerWebSocket<Sock>) {
    leave(ws);
    try {
      ws.terminate();
    } catch {}
  }

  const websocket = {
    maxPayloadLength: MAX_WS_PAYLOAD_BYTES,
    idleTimeout: 120,
    sendPings: true,
    open(ws: ServerWebSocket<Sock>) {
      if (ws.data.ear) return music.ears.open(ws);
      const { user, session, page } = ws.data;
      const mineBefore = [...socks.values()].filter((o) => o.data.user === user);
      // a page that lost its line and is back takes the place of its old self
      const old = page ? mineBefore.find((o) => o.data.page === page) : undefined;
      if (old) drop(old);
      else if (mineBefore.length >= MAX_SESSIONS_PER_USER) {
        // Enforce bounded concurrent sessions per member: whichever has been silent longest makes room, if it did not
        // answer when last asked
        const quiet = mineBefore.reduce((a, b) => (b.data.heard < a.data.heard ? b : a));
        if (performance.now() - quiet.data.heard > askEvery * 1.5) drop(quiet);
        else {
          try {
            ws.close(1008, "too many sessions");
          } catch {}
          return;
        }
      }
      socks.set(session, ws);
      for (const o of socks.values()) if (o !== ws) o.ping(); // is everybody who seems to be here really here?
      const mine: Presence = { session, user, cursor: null, view: null, focus: null, cam: false, mic: false, seat: false, place: null, show: null, hand: false, typing: false, touch: false };
      presence.set(session, mine);
      send(
        ws,
        {
          t: "welcome",
          roomId: roomId!,
          me: user,
          session,
          people: people(),
          doc: doc!,
          rev,
          peers: [...presence.values()].filter((p) => p.session !== session),
          ice: iceServers(session),
          relayOnly,
          activities: activities(),
          actOrigin: ws.data.actOrigin,
          now: Date.now(),
          build,
          asks: asks.shown(),
          helper: asks.ready,
          helperOf: asks.of,
          ...(ws.data.sent && store.lastSeq(user, ws.data.sent.writer) >= ws.data.sent.seq ? { have: true } : {}),
        },
        true,
        true,
      );
      freshPasses(session); // whoever was already here is about to connect to this device
      broadcast({ t: "peer", p: mine }, session);
      send(ws, { t: "music", m: music.now() });
      music.count();
      log("in:", members![user].name, `(${socks.size} device${socks.size === 1 ? "" : "s"})`);
    },
    pong(ws: ServerWebSocket<Sock>) {
      ws.data.heard = performance.now();
      noticeTogether();
    },
    message(ws: ServerWebSocket<Sock>, raw: string | Buffer) {
      ws.data.heard = performance.now();
      const text = typeof raw === "string" ? raw : raw.toString();
      if (ws.data.ear) return music.ears.message(ws, text);
      let msg: ToServer;
      try {
        msg = JSON.parse(text);
      } catch {
        return;
      }
      // Pointer moves are not counted: after a line has stalled, hundreds of them arrive at once, and what somebody
      // typed among them must not be thrown away.
      if (msg?.t !== "presence") {
        const now = performance.now();
        if (now - ws.data.msgWindowAt > 1000) {
          ws.data.msgWindowAt = now;
          ws.data.msgWindowCount = 0;
        }
        ws.data.msgWindowCount += 1;
        if (ws.data.msgWindowCount > 240) return;
      }
      if (msg?.t !== "ping" && msg?.t !== "rtc") music.touched();
      switch (msg?.t) {
        case "ops":
          return handleOps(ws, msg.ops, msg.cid, msg.writer, msg.seq);
        case "presence":
          return handlePresence(ws, msg.p);
        case "bubble": {
          const body = typeof msg.text === "string" ? msg.text.trim().slice(0, 500) : "";
          if (!body) return;
          // spoken words are not kept: this goes to whoever is here and nowhere else
          return broadcast({ t: "bubble", b: { id: token(6), user: ws.data.user, text: body, at: Date.now() } });
        }
        case "pose": {
          // (once at a time, however many press)
          const at = Date.now();
          if (at < posedAt + POSE_EVERY) return;
          posedAt = at;
          return broadcast({ t: "pose", by: ws.data.user, session: ws.data.session, at: at + POSE_IN });
        }
        case "rtc": {
          if (Buffer.byteLength(text, "utf8") > MAX_RTC_BYTES || typeof msg.to !== "string" || !msg.data || typeof msg.data !== "object") return;
          const to = socks.get(msg.to);
          // Only forward call signaling between the two different members
          if (to && to.data.user !== ws.data.user) send(to, { t: "rtc", from: ws.data.session, user: ws.data.user, data: msg.data });
          return;
        }
        case "ping":
          return typeof msg.c === "number" && Number.isFinite(msg.c) ? send(ws, { t: "pong", c: msg.c, now: Date.now() }) : undefined;
        case "zone":
          return handleZone(ws, msg.tz);
        case "music":
          return music.ask(ws.data.user, msg.ask, (m) => send(ws, { t: "music", m }));
        default:
          if (msg) asks.heard(ws.data.user, msg);
      }
    },
    close: (ws: ServerWebSocket<Sock>) => (ws.data.ear ? music.ears.close(ws) : leave(ws)),
  };

  // ------------------------------------------------------------ the room's own address

  const json = (body: any, status = 200, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": TYPES.json!, "cache-control": "no-store", "x-content-type-options": "nosniff", ...headers },
    });
  const locked = (door = members ? LOCKED : EMPTY) =>
    new Response(door, {
      status: 401,
      headers: { "content-type": TYPES.html!, "cache-control": "no-store", "x-content-type-options": "nosniff", "x-frame-options": "DENY" },
    });

  /** What a form on one of the room's own pages has sent: null when that is no JSON, and undefined when it is far too much for a form. */
  async function formOf(req: Request): Promise<any> {
    if (Number(req.headers.get("content-length") ?? "0") > MAX_FORM_BYTES) return;
    const raw = await req.arrayBuffer();
    if (raw.byteLength > MAX_FORM_BYTES) return;
    try {
      return JSON.parse(new TextDecoder().decode(raw));
    } catch {
      return null;
    }
  }

  /** The page that asks was opened by one of them, and this browser has let the other one in since. */
  const signedInAsAnother = (req: Request, m: Member) => (req.headers.get("x-room-member") || m.id) !== m.id;

  async function handle(req: Request, server: Server<Sock>): Promise<Response | undefined> {
    const url = new URL(req.url);
    const path = url.pathname;

    if (path === "/healthz") return new Response("ok", { headers: { "x-room-build": build, "cache-control": "no-store" } });

    if (path === "/enter") {
      try {
        newLinks(); // (one that was made a moment ago opens at once)
      } catch (e) {
        log("could not look for new links", e);
      }
      const k = url.searchParams.get("k") ?? "";
      const member = members && USER_IDS.map((id) => members![id]).find((m) => safeEqual(m.key, k));
      if (!member) {
        await Bun.sleep(400); // slow down guessing
        return locked();
      }
      // straight on to an address without the key in it, and nothing after this is told where it came from
      return new Response(null, {
        status: 302,
        headers: { location: "./", "set-cookie": setCookie(req, member.key), "cache-control": "no-store", "referrer-policy": "no-referrer" },
      });
    }

    if (path === "/setup" && req.method === "GET") {
      if (!setupToken) return locked(TAKEN);
      if (!safeEqual(setupToken, url.searchParams.get("k") ?? "")) return locked();
      return (
        fileFrom(
          clientDir,
          "setup.html",
          {
            "cache-control": "no-store",
            "x-frame-options": "DENY",
            "referrer-policy": "no-referrer",
            "content-security-policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
          },
          req,
        ) ?? locked()
      );
    }
    if (path === "/api/setup" && req.method === "POST") {
      if (!setupToken) return locked();
      if (!sameOrigin(req)) return notHere(req), json({ error: `This room was told that its address is ${cfg.url ? new URL(cfg.url).origin : "another one"}. Open the setup link there, or correct the address in its settings.` }, 401);
      const body = await formOf(req);
      if (body === undefined) return json({ error: "Too large." }, 413);
      if (!safeEqual(setupToken, String(body?.k ?? ""))) return locked();
      const made = setUp(body);
      if (typeof made === "string") return json({ error: made }, 400);
      const base = baseUrl(req);
      return json({ links: { a: `${base}/enter?k=${made.a.key}`, b: `${base}/enter?k=${made.b.key}` }, names: { a: made.a.name, b: made.b.name } }, 200, {
        "set-cookie": setCookie(req, made.a.key),
      });
    }
    // the setup page needs its fonts, and the picture of the room behind it, before anyone has a key
    if (setupToken && (path.startsWith("/fonts/") || path === "/setup.js" || path === "/room/welcome.webp")) {
      const immutable = url.searchParams.get("v") === build;
      return fileFrom(clientDir, path, { "cache-control": immutable ? "private, max-age=31536000, immutable" : "no-cache" }, req) ?? locked();
    }

    if (ICONS.has(path)) {
      const immutable = url.searchParams.get("v") === build;
      return fileFrom(clientDir, path, { "cache-control": immutable ? "private, max-age=31536000, immutable" : "no-cache" }, req) ?? new Response("", { status: 404 });
    }

    // What a browser reads to install the room as an app. On Apple's devices the app starts at its owner's private
    // link, so it lets them in even if it has lost its cookies. The others do not need that, and must not be given it:
    // Chrome sends the start address to Google, to build the app on Android and to sync it on a computer.
    if (path === "/app.webmanifest") {
      // the page that is being kept says whose it is, even if someone else's link was opened in this browser since
      const owner = whoseAppPass(url) ?? whoIs(req);
      if (!owner) return locked();
      const manifest = readManifest(join(clientDir, "app.webmanifest"));
      if (!manifest) return new Response("", { status: 404 });
      return json(appStandsAlone(req) ? { ...manifest, start_url: `/enter?k=${owner.key}` } : manifest, 200, {
        "content-type": "application/manifest+json; charset=utf-8",
        "cache-control": "no-store, private",
        "cross-origin-resource-policy": "same-origin",
        "referrer-policy": "no-referrer",
      });
    }

    const member = whoIs(req);
    if (!member || !doc) return locked();

    if (path === "/ws" || path === "/music") {
      if (!sameOrigin(req)) return notHere(req), locked();
      const [writer = "", seq = ""] = (url.searchParams.get("sent") ?? "").split(":");
      const page = url.searchParams.get("page") ?? "";
      const at = performance.now();
      const sent = /^[a-zA-Z0-9_-]{4,48}$/.test(writer) && /^\d{1,15}$/.test(seq) ? { writer, seq: Number(seq) } : null;
      const ok = server.upgrade(req, {
        data: { user: member.id, session: token(9), actOrigin: actOrigin(req), page: /^[a-zA-Z0-9_-]{6,48}$/.test(page) ? page : null, since: at, heard: at, sent, bootstrapped: false, opWindowAt: 0, opWindowCount: 0, msgWindowAt: 0, msgWindowCount: 0, ...(path === "/music" ? { ear: music.newEar() } : {}) },
      });
      return ok ? undefined : new Response("expected a websocket", { status: 400 });
    }

    if (path === "/" || path === "/index.html") {
      const act = actOrigin(req);
      const headers = {
        "cache-control": "no-store",
        "set-cookie": setCookie(req, member.key), // keeps this device signed in
        "referrer-policy": "strict-origin-when-cross-origin",
        "x-frame-options": "DENY",
        "content-security-policy": [
          "default-src 'self'",
          "img-src 'self' data: blob:",
          "media-src 'self' blob: mediastream:",
          "style-src 'self' 'unsafe-inline'",
          // 'self' covers the room's own live connection too. Naming ws: here would let the page reach any site at all
          // in Safari, which reads it as "http and https as well".
          "connect-src 'self'",
          `frame-src ${act}`,
          "frame-ancestors 'none'",
          "base-uri 'none'",
          "form-action 'self'",
        ].join("; "),
      };
      const page = fileFrom(clientDir, "index.html", headers, appStandsAlone(req) ? undefined : req);
      if (!page) return locked();
      if (!appStandsAlone(req)) return page;
      const html = (await page.text()).replace('href="app.webmanifest"', `href="app.webmanifest?pass=${appPass(member)}"`);
      return new Response(html, { headers: page.headers });
    }

    if (path.startsWith("/assets/")) {
      const rel = path.slice("/assets/".length);
      const etag = `"${rel}"`;
      if (req.headers.get("if-none-match") === etag && existsSync(join(store.assetsDir, normalize(rel)))) {
        return new Response(null, { status: 304, headers: { etag, "cache-control": "private, no-cache" } });
      }
      // Personal photos can be erased: use ETag revalidation rather than year-long immutable caching.
      return fileFrom(store.assetsDir, rel, { etag, "cache-control": "private, no-cache" }, req) ?? new Response("", { status: 404 });
    }

    if (path === "/api/assets" && req.method === "POST") {
      if (!sameOrigin(req)) return locked();
      if (signedInAsAnother(req, member)) return json({ error: SIGNED_IN_AS_ANOTHER }, 409);
      const declaredLen = Number(req.headers.get("content-length") ?? "0");
      if (declaredLen > MAX_ASSET_BYTES) return json({ error: "That picture is too large." }, 413);
      if (declaredLen > 0 && store.assetsTotalBytes() + reservedUploadBytes + declaredLen > MAX_TOTAL_ASSETS_BYTES) {
        return json({ error: "Picture storage is full." }, 507);
      }
      const bytes = new Uint8Array(await req.arrayBuffer());
      if (bytes.byteLength > MAX_ASSET_BYTES) return json({ error: "That picture is too large." }, 413);
      if (store.assetsTotalBytes() + reservedUploadBytes + bytes.byteLength > MAX_TOTAL_ASSETS_BYTES) return json({ error: "Picture storage is full." }, 507);
      const ext = sniffImage(bytes);
      if (!ext) return json({ error: "That doesn't look like a picture." }, 415);
      const name = `${randomBytes(12).toString("hex")}.${ext}`;
      const dest = join(store.assetsDir, name);
      const tmp = `${dest}.tmp.${process.pid}.${Date.now()}`;
      reservedUploadBytes += bytes.byteLength;
      try {
        await Bun.write(tmp, bytes);
        renameSync(tmp, dest);
        try {
          store.stageAsset(name, member.id, clock());
        } catch (e) {
          rmSync(dest, { force: true });
          throw e;
        }
        store.noteAssetBytesDelta(bytes.byteLength);
      } catch (e) {
        rmSync(tmp, { force: true });
        throw e;
      } finally {
        reservedUploadBytes = Math.max(0, reservedUploadBytes - bytes.byteLength);
      }
      return json({ asset: name });
    }

    // an iPhone's picture, for a browser that cannot open it: here is one it can. Nothing is stored
    if (path === "/api/readable" && req.method === "POST") {
      if (!sameOrigin(req)) return locked();
      if (Number(req.headers.get("content-length") ?? "0") > MAX_ASSET_BYTES) return json({ error: "That picture is too large." }, 413);
      const bytes = new Uint8Array(await req.arrayBuffer());
      if (bytes.byteLength > MAX_ASSET_BYTES) return json({ error: "That picture is too large." }, 413);
      const kind = unusualPicture(bytes);
      if (!kind) return json({ error: "That doesn't look like a picture." }, 415);
      const jpeg = await toJpeg(bytes, kind, cfg.pictureTool);
      if (!jpeg) return json({ error: "This browser can't open that kind of picture. Add it from Safari or from your phone." }, 415);
      return new Response(jpeg as any, { headers: { "content-type": "image/jpeg", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
    }

    if (path.startsWith("/api/music/")) return music.http(url, member.id);

    if (path === "/api/link") {
      return json({ link: `${baseUrl(req)}/enter?k=${member.key}`, me: member.id, roomId });
    }

    // The key for the helper: one of them puts it in, and either takes it out. It goes in here and never comes out again, and
    // both are told over their lines that there is a helper now, or none any more.
    if (path === "/api/helper" && (req.method === "PUT" || req.method === "DELETE")) {
      if (!sameOrigin(req)) return locked();
      if (signedInAsAnother(req, member)) return json({ error: SIGNED_IN_AS_ANOTHER }, 409);
      let no: string | null;
      if (req.method === "DELETE") no = asks.takeKey(member.id);
      else {
        const body = await formOf(req);
        if (body === undefined) return json({ error: "Too large." }, 413);
        server.timeout(req, 60); // (Claude is asked about it first, and a line that is silent for so long would be cut)
        no = await asks.putKey(member.id, body?.key);
      }
      return no ? json({ error: no }, 422) : json({ ok: true });
    }

    if (path === "/api/snapshots") {
      return json({ snapshots: store.snapshots() });
    }
    if (path === "/api/keep" && req.method === "POST") {
      if (!sameOrigin(req)) return locked();
      saveNow();
      store.keep(doc, clock());
      return json({ ok: true });
    }

    const immutable = url.searchParams.get("v") === build;
    const file = fileFrom(
      clientDir,
      path,
      {
        "cache-control": immutable ? "private, max-age=31536000, immutable" : "no-cache",
      },
      req,
    );
    return file ?? new Response("", { status: 404 });
  }

  // ------------------------------------------------------------ the activity frame's address

  function handleActivity(req: Request): Response {
    const url = new URL(req.url);
    if (url.pathname === "/healthz") return new Response("ok", { headers: { "x-room-build": build, "cache-control": "no-store" } });
    if (!whoIs(req)) return locked();
    const parts = url.pathname.split("/").filter(Boolean);
    const immutable = url.searchParams.get("v") === build;
    const shared = {
      "cache-control": immutable ? "private, max-age=31536000, immutable" : "no-cache",
      "cross-origin-resource-policy": "same-site",
    };
    // things every activity can use: the kit (connect to the room, fonts, base styles)
    if (parts[0] === "kit" || parts[0] === "fonts") {
      const root = parts[0] === "kit" ? join(cfg.dist, "kit") : join(clientDir, "fonts");
      return fileFrom(root, parts.slice(1).join("/"), shared, req) ?? new Response("", { status: 404 });
    }
    const id = parts[0] ?? "";
    if (!ACT_ID_RE.test(id)) return new Response("", { status: 404 });
    const found = activityRoot(id);
    if (!found) return new Response("", { status: 404 });
    const rel = parts.slice(1).join("/") || "index.html";
    if (found.builtin && id === "map" && rel === "servers.json") return json(cfg.map ?? {}, 200, { ...shared, "cache-control": "no-store" });
    const cache = found.builtin && immutable ? "private, max-age=31536000, immutable" : "no-cache";
    return fileFrom(found.root, rel, { ...shared, "cache-control": cache, "content-security-policy": activityCsp(found.root, req) }, req) ?? new Response("", { status: 404 });
  }

  const hostname = cfg.host ?? "127.0.0.1";
  const main = Bun.serve<Sock>({
    port: cfg.port,
    hostname,
    maxRequestBodySize: MAX_ASSET_BYTES + 64 * 1024,
    websocket,
    async fetch(req, server) {
      try {
        return await handle(req, server);
      } catch (e) {
        log("request failed", e);
        return new Response("", { status: 500 });
      }
    },
  });
  const act = Bun.serve({
    port: cfg.actPort,
    hostname,
    maxRequestBodySize: 1024, // (things are fetched here, and nothing is ever sent)
    fetch(req) {
      try {
        return handleActivity(req);
      } catch (e) {
        log("activity request failed", e);
        return new Response("", { status: 500 });
      }
    },
  });

  // when asked for "any free port" (tests), remember which ones we actually got
  cfg.port = main.port as number;
  cfg.actPort = act.port as number;

  if (setupToken) log("room is not set up yet. Open:", readFileSync(join(cfg.data, "setup-link.txt"), "utf8").trim());
  log(`room listening on ${hostname}:${main.port}, activity frame on ${hostname}:${act.port}, data in ${cfg.data}`);

  return {
    port: main.port as number,
    actPort: act.port as number,
    store,
    get doc() {
      return doc;
    },
    get members() {
      return members;
    },
    get setupToken() {
      return setupToken;
    },
    setUp,
    links(base = cfg.url ?? `http://localhost:${main.port}`) {
      const b = base.replace(/\/$/, "");
      return members ? { a: `${b}/enter?k=${members.a.key}`, b: `${b}/enter?k=${members.b.key}` } : null;
    },
    async stop() {
      clearInterval(backupTimer);
      clearInterval(sweepTimer);
      clearInterval(askTimer);
      asks.stop();
      await music.stop();
      saveNow();
      for (const ws of socks.values()) ws.close();
      // not awaited: Bun's stop() can wait forever on connections that are mid-close
      void main.stop(true);
      void act.stop(true);
      await Bun.sleep(20);
      store.close();
    },
  };
}

export type Room = Awaited<ReturnType<typeof startRoom>>;
