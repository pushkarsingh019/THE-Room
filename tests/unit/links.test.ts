// `links` and `links new`: a link that got into the wrong hands is worth nothing any more, while the room is running.
import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { printLinks } from "../../src/server/links";
import { startRoom, type Room } from "../../src/server/room";
import type { UserId } from "../../src/shared/doc";
import { twoPeople, until } from "./two-people";

const open: { room?: Room; dir: string }[] = [];
afterEach(async () => {
  for (const { room, dir } of open.splice(0)) {
    await room?.stop().catch(() => {});
    rmSync(dir, { recursive: true, force: true });
  }
});
const tempDir = () => mkdtempSync(join(tmpdir(), "room-links-"));

async function aRoom(names = { a: "Ana", b: "Ben" }, askEvery = 40) {
  const dir = tempDir();
  mkdirSync(join(dir, "dist/client"), { recursive: true });
  writeFileSync(join(dir, "dist/client/index.html"), "<!doctype html><title>room</title>");
  const room = await startRoom({ data: join(dir, "data"), dist: join(dir, "dist"), port: 0, actPort: 0, quiet: true, askEvery });
  room.setUp({ a: { name: names.a }, b: { name: names.b } });
  open.push({ room, dir });
  const base = `http://127.0.0.1:${room.port}`;
  const says = (...args: string[]) => {
    const lines: string[] = [];
    const code = printLinks(join(dir, "data"), base, args, (s) => lines.push(s));
    const link = (name: string) => lines.find((l) => l.startsWith(`${name}: `))?.slice(name.length + 2);
    return { code, text: lines.join("\n"), link };
  };
  const line = async (who: UserId, path = "/ws") => {
    const got: any[] = [];
    let shut = false;
    const ws = new WebSocket(base.replace("http", "ws") + path, { headers: { cookie: `room=${room.members![who].key}`, origin: base } } as any);
    ws.onmessage = (e) => typeof e.data === "string" && got.push(JSON.parse(e.data));
    ws.onclose = () => (shut = true);
    await until(() => got.length, `${who} is let in at ${path}`);
    return { ws, got, shut: () => shut };
  };
  const door = async (link: string) => (await fetch(link, { redirect: "manual" })).status;
  return { room, dir, base, says, line, door };
}

describe("the private links", () => {
  test("before the room is made there is only the way to make it, and looking makes no files", () => {
    const dir = tempDir();
    open.push({ dir });
    const lines: string[] = [];
    expect(printLinks(dir, "http://x", [], (s) => lines.push(s))).toBe(0);
    expect(lines.join()).toContain("start the room once first");
    expect(printLinks(dir, "http://x", ["new", "both"], (s) => lines.push(s))).toBe(1);
    expect(readdirSync(dir)).toEqual([]);
  });

  test("each has one, and it lets them in", async () => {
    const { says, door } = await aRoom();
    const { code, link } = says();
    expect(code).toBe(0);
    expect([await door(link("Ana")!), await door(link("Ben")!)]).toEqual([302, 302]);
  });

  test("a new one for Ana: the old one is worth nothing, whoever came in by it is out, and Ben is not disturbed", async () => {
    const { room, says, line, door } = await aRoom();
    const before = says();
    const [hers, listening, his] = [await line("a"), await line("a", "/music"), await line("b")];
    const cookie = `room=${room.members!.a.key}`;
    const { code, text, link } = says("new", "ana");
    expect(code).toBe(0);
    expect(text).not.toContain("Ben: ");
    expect(link("Ana")).not.toBe(before.link("Ana"));
    await until(() => hers.shut() && listening.shut(), "her old devices are out, the music too");
    await until(() => his.got.some((m) => m.t === "gone"), "and Ben is told that they have gone");
    expect(his.shut()).toBe(false);
    expect(await door(before.link("Ana")!)).toBe(401);
    expect((await fetch(`http://127.0.0.1:${room.port}/`, { headers: { cookie } })).status).toBe(401);
    expect([await door(link("Ana")!), await door(before.link("Ben")!)]).toEqual([302, 302]);
    expect((await line("a")).got[0].me).toBe("a"); // and by the new one she is in again, as herself
  });

  test("a new one opens the room at once, and not only when the room has looked by itself", async () => {
    const { says, door } = await aRoom(undefined, 60_000);
    const before = says();
    expect([await door(says("new", "Ana").link("Ana")!), await door(before.link("Ana")!)]).toEqual([302, 401]);
  });

  test("a page that is open with the old one starts again, and so comes to the closed door; the other person's does not", async () => {
    const two = await twoPeople({ askEvery: 40 });
    try {
      expect(printLinks(two.data, two.base, ["new", "Ana"], () => {})).toBe(0);
      await until(() => two.a.reloads(), "her page starts again");
      await until(() => !Object.values(two.b.get().peers).some((p) => p.user === "a"), "and he sees that she is out");
      expect([two.b.get().phase, two.b.reloads()]).toEqual(["in", 0]);
    } finally {
      await two.stop();
    }
  });

  test("what the running room writes down about somebody does not bring the old link back", async () => {
    const { room, says, line } = await aRoom();
    const his = await line("b");
    const old = room.members!.a.key;
    const { link } = says("new", "Ana");
    his.ws.send(JSON.stringify({ t: "zone", tz: "Asia/Kolkata" })); // at once, before the room has looked
    await until(() => room.members!.b.tz === "Asia/Kolkata", "his time zone is known");
    expect(room.members!.a.key).not.toBe(old);
    expect(says().link("Ana")).toBe(link("Ana"));
  });

  test("it asks whose, and does nothing until it knows", async () => {
    const { says } = await aRoom();
    const before = says().text;
    for (const args of [["new"], ["new", "Carl"], ["again"], ["Ana"]]) {
      const { code, text } = says(...args);
      expect(code).toBe(1);
      expect(text).toContain("links new Ana");
    }
    expect(says().text).toBe(before);
    const both = says("new", "both");
    expect(both.code).toBe(0);
    for (const name of ["Ana", "Ben"]) expect(before).not.toContain(both.link(name)!);
  });

  test("two of the same name are told apart by first and second", async () => {
    const { says } = await aRoom({ a: "Sam", b: "sam" });
    const before = says();
    expect(says("new", "sam")).toMatchObject({ code: 1 });
    expect(says("new", "sam").text).toContain(`"b" for the second`);
    expect(says("new", "b").code).toBe(0);
    expect([says().link("Sam") === before.link("Sam"), says().link("sam") === before.link("sam")]).toEqual([true, false]);
  });
});
