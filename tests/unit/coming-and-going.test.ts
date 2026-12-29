// Who is in the room: judged by what is heard from a device, not by whether it said goodbye.
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startRoom, type Room, type RoomConfig } from "../../src/server/room";
import type { UserId } from "../../src/shared/doc";
import { twoPeople, until } from "./two-people";

const open: { room: Room; dir: string }[] = [];
afterEach(async () => {
  for (const { room, dir } of open.splice(0)) {
    await room.stop().catch(() => {});
    rmSync(dir, { recursive: true, force: true });
  }
});

async function aRoom(cfg: Partial<RoomConfig> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "room-going-"));
  const room = await startRoom({ data: dir, dist: join(dir, "dist"), port: 0, actPort: 0, quiet: true, build: "test", askEvery: 60, ...cfg });
  room.setUp({ a: { name: "Ana" }, b: { name: "Ben" } });
  open.push({ room, dir });
  const base = `http://127.0.0.1:${room.port}`;
  /** A device that answers when it is asked, as every browser does by itself. */
  const device = async (who: UserId, query = "") => {
    const got: any[] = [];
    const ws = new WebSocket(`${base.replace("http", "ws")}/ws${query}`, { headers: { cookie: `room=${room.members![who].key}`, origin: base } } as any);
    let shut = false;
    ws.onmessage = (e) => got.push(JSON.parse(String(e.data)));
    ws.onclose = () => (shut = true);
    const welcome = await until(() => got.find((m) => m.t === "welcome") ?? (shut && { shut }), `${who} is let in`);
    return { ws, got, welcome, shut: () => shut, peers: () => got.filter((m) => m.t === "gone").map((m) => m.session) };
  };
  /** A device whose line is up but behind which nobody is left: it never answers. */
  const ghost = async (who: UserId, query = "") => {
    const s = net.connect(room.port, "127.0.0.1");
    s.on("error", () => {});
    const got: Buffer[] = [];
    let shut = false;
    s.on("data", (d) => got.push(Buffer.from(d)));
    s.on("close", () => (shut = true));
    s.write(
      [`GET /ws${query} HTTP/1.1`, `Host: 127.0.0.1:${room.port}`, `Origin: ${base}`, `Cookie: room=${room.members![who].key}`, "Upgrade: websocket", "Connection: Upgrade", "Sec-WebSocket-Version: 13", "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==", "", ""].join("\r\n"),
    );
    const text = () => Buffer.concat(got).toString("latin1");
    await until(() => text().includes('"welcome"'), "the ghost was let in");
    return { session: text().match(/"session":"([^"]+)"/)![1]!, shut: () => shut };
  };
  return { room, device, ghost };
}

describe("a device that goes without a word", () => {
  test("is out of the room soon, however much is still being sent to it", async () => {
    const { device, ghost } = await aRoom();
    const gone = await ghost("a");
    const b = await device("b");
    expect(b.welcome.peers.map((p: any) => p.session)).toEqual([gone.session]);
    // Ben goes on moving about, and calling her
    const busy = setInterval(() => {
      b.ws.send(JSON.stringify({ t: "presence", p: { cursor: { x: Math.random(), y: 1 } } }));
      b.ws.send(JSON.stringify({ t: "rtc", to: gone.session, data: { again: true } }));
    }, 10);
    await until(() => b.peers().includes(gone.session), "Ben is told she has gone", 1500);
    clearInterval(busy);
    await until(gone.shut, "and the line is put down");
  });

  test("one that is only quiet stays in", async () => {
    const { device } = await aRoom();
    const a = await device("a");
    const b = await device("b");
    await Bun.sleep(600); // ten times the asking, and not a word from either page
    expect([a.shut(), b.shut(), a.peers(), b.peers()]).toEqual([false, false, [], []]);
  });

  test("the same page coming back takes the place of its old self at once", async () => {
    const { device, ghost } = await aRoom({ askEvery: 60_000 });
    const b = await device("b");
    const old = await ghost("a", "?page=page-one");
    const elsewhere = await device("a", "?page=page-two"); // another device of hers is left alone
    const back = await device("a", "?page=page-one");
    await until(() => b.peers().includes(old.session), "her old self is gone");
    expect(back.welcome.peers.map((p: any) => p.session).sort()).toEqual([b.welcome.session, elsewhere.welcome.session].sort());
    // and nobody can put the other person out that way
    await device("b", "?page=page-one");
    await Bun.sleep(30);
    expect(back.shut()).toBe(false);
  });

  test("ten of them do not keep the person out", async () => {
    const { device, ghost } = await aRoom({ askEvery: 200 });
    const first = await ghost("a");
    for (let i = 0; i < 9; i++) await ghost("a");
    await Bun.sleep(320); // they have been asked, and did not answer
    const her = await device("a");
    expect(her.welcome.t).toBe("welcome");
    await until(first.shut, "the one that has been silent longest made room");
  });
});

describe("a lamp is only for a day they were really here together", () => {
  test("not when one of them had already gone without a word", async () => {
    const { room, ghost, device } = await aRoom();
    await ghost("a");
    await Bun.sleep(20);
    const b = await device("b");
    await until(() => b.peers().length, "Ana is known to have gone");
    expect(room.doc!.together).toEqual([]);
  });

  test("at once when both are", async () => {
    const { room, device } = await aRoom({ askEvery: 60_000 });
    await device("a");
    await device("b");
    await until(() => room.doc!.together.length === 1, "the lamp");
  });

  test("and still here when a new day begins at four, they get that day's lamp too", async () => {
    let now = new Date(2026, 11, 22, 3, 30).getTime();
    const { room, device } = await aRoom({ now: () => now });
    const a = await device("a");
    const b = await device("b");
    await until(() => room.doc!.together.length === 1, "the lamp for the evening");
    expect(room.doc!.together).toEqual(["2026-12-21"]);
    now = new Date(2026, 11, 22, 4, 40).getTime();
    await until(() => room.doc!.together.length === 2, "the lamp for the morning", 1000);
    expect(room.doc!.together).toEqual(["2026-12-21", "2026-12-22"]);
    a.ws.close();
    b.ws.close();
  });
});

describe("finding the room again", () => {
  test("a page that lost its line is there once, not twice", async () => {
    const two = await twoPeople();
    two.a.line.goDead(); // without a word
    await Bun.sleep(20);
    two.a.fire("window", "online"); // (the browser notices the network came back)
    two.a.line.mend();
    await until(() => two.a.get().phase === "in" && Object.keys(two.b.get().peers).length === 1 && two.b.get().peers[two.a.get().session!], "Ben sees one Ana, the live one");
    await two.stop();
  });

  test("a room that lets nobody stay is knocked on less and less", async () => {
    let knocks = 0;
    const shutAgain = Bun.serve({
      hostname: "127.0.0.1", // (listening everywhere, it could be given the port of another program that listens only here)
      port: 0,
      fetch: (req, s) => (req.url.includes("/ws") && s.upgrade(req) ? undefined : new Response("{}")),
      websocket: { open: (ws) => (knocks++, ws.close(1008, "too many sessions")), message() {} },
    });
    const two = await twoPeople();
    two.a.line.cut();
    await until(() => two.a.get().phase === "away", "away");
    two.a.line.redirect = `ws://127.0.0.1:${shutAgain.port}/ws`;
    two.a.line.mend();
    await Bun.sleep(2500);
    expect(knocks).toBeGreaterThan(1);
    expect(knocks).toBeLessThan(6); // it was about four a second
    await two.stop();
    shutAgain.stop(true);
  });
});
