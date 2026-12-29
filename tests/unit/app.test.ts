// The room as an app of its own: what the server hands to a browser that wants to install it.
import { afterEach, describe, expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startRoom, type Room } from "../../src/server/room";

const client = join(import.meta.dir, "../../src/client");
const ICONS = ["icon.svg", "icon-180.png", "icon-192.png", "icon-512.png", "icon-512-whole.png"];

const SAFARI = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1";
const IPHONE_CHROME = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0.0.0 Mobile/15E148 Safari/604.1";
const CHROME = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
const EDGE = `${CHROME} Edg/143.0.0.0`;
const ANDROID = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36";
const FIREFOX = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:146.0) Gecko/20100101 Firefox/146.0";

const dirs: string[] = [];
const rooms: Room[] = [];
const tempDir = () => {
  const d = mkdtempSync(join(tmpdir(), "room-app-test-"));
  dirs.push(d);
  return d;
};

async function open(extra = {}) {
  const dist = tempDir();
  mkdirSync(join(dist, "client"), { recursive: true });
  cpSync(join(client, "index.html"), join(dist, "client/index.html"));
  writeFileSync(join(dist, "client/app.js"), "console.log(1)");
  for (const f of ["app.webmanifest", ...ICONS]) cpSync(join(client, f), join(dist, "client", f));
  const room = await startRoom({ data: tempDir(), dist, port: 0, actPort: 0, quiet: true, ...extra });
  rooms.push(room);
  room.setUp({ a: { name: "Ana" }, b: { name: "Ben" } });
  const base = `http://127.0.0.1:${room.port}`;
  const m = room.members!;
  const ask = (who: "a" | "b" | null, ua: string) =>
    fetch(`${base}/app.webmanifest`, { redirect: "manual", headers: { "user-agent": ua, ...(who ? { cookie: `room=${m[who].key}` } : {}) } });
  return { room, base, keys: { a: m.a.key, b: m.b.key }, ask };
}

afterEach(async () => {
  for (const r of rooms.splice(0)) await r.stop().catch(() => {});
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("installing the room", () => {
  test("on Apple's devices each person's app starts at their own private link", async () => {
    const { ask, keys } = await open();
    for (const ua of [SAFARI, IPHONE, IPHONE_CHROME]) {
      for (const who of ["a", "b"] as const) {
        const res = await ask(who, ua);
        expect(res.status).toBe(200);
        expect(res.headers.get("content-type")).toContain("application/manifest+json");
        const text = await res.text();
        expect(JSON.parse(text).start_url).toBe(`/enter?k=${keys[who]}`);
        expect(text).not.toContain(keys[who === "a" ? "b" : "a"]);
      }
    }
  });

  test("a browser that would pass the start address on to its maker is never given a key", async () => {
    const { ask, keys } = await open();
    for (const ua of [CHROME, EDGE, ANDROID, FIREFOX, "", "something new"]) {
      const res = await ask("a", ua);
      expect(res.status).toBe(200);
      const text = await res.text();
      expect(JSON.parse(text).start_url).toBe("/");
      expect(text).not.toContain(keys.a);
      expect(text).not.toContain(keys.b);
    }
  });

  test("a stranger gets the closed door, whatever they say they are", async () => {
    const { ask, base } = await open();
    for (const ua of [SAFARI, CHROME]) {
      const res = await ask(null, ua);
      expect(res.status).toBe(401);
      expect(await res.text()).not.toContain("start_url");
    }
    const wrong = await fetch(`${base}/app.webmanifest`, { headers: { cookie: "room=not-a-key", "user-agent": SAFARI } });
    expect(wrong.status).toBe(401);
  });

  test("Safari's page carries a pass for reading the manifest without a cookie, and the pass wears off", async () => {
    let now = Date.UTC(2026, 11, 22, 20, 50);
    const { base, keys } = await open({ now: () => now });
    const linkIn = async (who: "a" | "b", ua: string) => {
      const res = await fetch(`${base}/`, { headers: { cookie: `room=${keys[who]}`, "user-agent": ua } });
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(res.headers.get("content-security-policy")).toContain("default-src 'self'");
      const html = await res.text();
      expect(html).not.toContain(keys[who]);
      return html.match(/<link rel="manifest" href="([^"]+)"/)![1]!;
    };
    for (const who of ["a", "b"] as const) {
      const link = await linkIn(who, IPHONE);
      const read = () => fetch(`${base}/${link}`, { headers: { "user-agent": IPHONE } });
      expect(((await (await read()).json()) as any).start_url).toBe(`/enter?k=${keys[who]}`);
      now += 3_600_000;
      expect((await read()).status).toBe(200);
      now += 3_600_000;
      expect((await read()).status).toBe(401);
      expect((await fetch(`${base}/${link}x`, { headers: { "user-agent": IPHONE } })).status).toBe(401);
    }
    const pass = (await linkIn("a", SAFARI)).split("?")[1]!;
    // Ana's page is still open when Ben's link is opened in the same browser: what she keeps from it is hers
    const hers = (await (await fetch(`${base}/app.webmanifest?${pass}`, { headers: { cookie: `room=${keys.b}`, "user-agent": SAFARI } })).json()) as any;
    expect(hers.start_url).toBe(`/enter?k=${keys.a}`);
    for (const p of ["/", "/api/link", "/app.js"]) expect((await fetch(`${base}${p}?${pass}`)).status).toBe(401); // it opens nothing else
    expect(await linkIn("a", CHROME)).toBe("app.webmanifest");
  });

  test("nobody may keep a copy of it, not even the browser", async () => {
    const { ask } = await open();
    for (const [who, ua] of [["a", SAFARI], ["b", CHROME], [null, SAFARI]] as const) {
      expect((await ask(who, ua)).headers.get("cache-control")).toContain("no-store");
    }
    const mine = await ask("a", SAFARI);
    expect(mine.headers.get("cache-control")).toBe("no-store, private");
    expect(mine.headers.get("etag")).toBeNull();
  });

  test("it says nothing about who the two of you are, and the app is the same app for both", async () => {
    const { ask } = await open();
    for (const ua of [SAFARI, CHROME]) {
      const [a, b] = [await (await ask("a", ua)).json(), await (await ask("b", ua)).json()] as any[];
      expect(JSON.stringify([a, b])).not.toMatch(/Ana|Ben/);
      expect(a.id).toBe("/"); // without this a browser would use the start address, key and all, as the app's name for itself
      expect(b.id).toBe("/");
    }
  });

  test("the icons load without a key, and nothing else does", async () => {
    const { base, ask } = await open();
    const manifest = (await (await ask("a", CHROME)).json()) as any;
    for (const icon of manifest.icons) {
      const res = await fetch(base + icon.src);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("image/png");
      const png = new DataView(await res.arrayBuffer());
      expect(`${png.getUint32(16)}x${png.getUint32(20)}`).toBe(icon.sizes);
    }
    for (const f of ICONS) expect((await fetch(`${base}/${f}`)).status).toBe(200);
    for (const p of ["/", "/app.js", "/index.html", "/icon.svg/../app.js", "/icon-1024.png", "/icons"]) expect((await fetch(base + p)).status).toBe(401);
  });

  test("a private link leads straight on to an address without the key, and says nothing of where it came from", async () => {
    const { room, base, keys } = await open();
    const res = await fetch(room.links(base)!.a, { redirect: "manual" });
    expect(res.status).toBe(302);
    expect(new URL(res.headers.get("location")!, `${base}/enter`).href).toBe(`${base}/`);
    expect(res.headers.get("location")).not.toContain(keys.a);
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  test("the window is the same colour before the page is there as after", () => {
    const html = readFileSync(join(client, "index.html"), "utf8");
    const colour = html.match(/name="theme-color" content="([^"]+)"/)![1]!;
    const manifest = JSON.parse(readFileSync(join(client, "app.webmanifest"), "utf8"));
    expect(manifest.theme_color).toBe(colour);
    expect(manifest.background_color).toBe(colour);
  });
});
