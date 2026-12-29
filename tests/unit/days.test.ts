// Whose midnight ends a day in the room: a rented server has none of its own, and goes by whoever made the room.
import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startRoom } from "../../src/server/room";
import { twoPeople, until } from "./two-people";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** The day on a calendar in this place. */
const dayIn = (zone: string) => new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format();
// where it is a day later than in the other at any hour (their signs are the wrong way round, as they always are)
const [EARLY, LATE] = ["Etc/GMT-14", "Etc/GMT+12"];

/** Start the room the way a server does, in a folder where Ana lives in `ana`; the name of the copy it makes says which day it takes it to be. */
async function dayOnServer(ana: string, TZ: string) {
  const dir = mkdtempSync(join(tmpdir(), "room-days-"));
  dirs.push(dir);
  const first = await startRoom({ data: dir, dist: join(dir, "dist"), port: 0, actPort: 0, quiet: true });
  first.setUp({ a: { name: "Ana" }, b: { name: "Ben" } });
  first.store.set("members", JSON.stringify({ a: { ...first.members!.a, tz: ana }, b: { ...first.members!.b, tz: "Europe/Paris" } }));
  await first.stop();
  rmSync(join(dir, "backups"), { recursive: true, force: true });
  // (it does not start without the pages it is to show; here nobody looks at them)
  const ROOM_DIST = join(dir, "dist");
  mkdirSync(join(ROOM_DIST, "client"), { recursive: true });
  writeFileSync(join(ROOM_DIST, "client/index.html"), "");
  const env = { ...process.env, TZ, ROOM_DATA: dir, ROOM_DIST, ROOM_PORT: "0", ROOM_ACT_PORT: "0" };
  const p = Bun.spawn(["bun", join(import.meta.dir, "../../src/server/main.ts")], { env, stdout: "ignore", stderr: "ignore" });
  const copies = () => {
    try {
      return readdirSync(join(dir, "backups")).filter((f) => /^room-[\d-]+\.db$/.test(f));
    } catch {
      return [];
    }
  };
  const copy = await until(() => copies()[0], "the day's copy", 20_000);
  p.kill();
  await p.exited;
  return copy.slice("room-".length, -".db".length);
}

test("a server without a time zone goes by that of whoever made the room; one that has its own keeps it", async () => {
  const [early, late, own] = await Promise.all([dayOnServer(EARLY, ""), dayOnServer(LATE, ""), dayOnServer(EARLY, LATE)]);
  expect(early).toBe(dayIn(EARLY));
  expect(late).toBe(dayIn(LATE));
  expect(own).toBe(dayIn(LATE));
  expect(early > late).toBe(true);
});

test("it is told as soon as the first of the two is in, and again when they have travelled; the second does not count", async () => {
  const told: string[] = [];
  const two = await twoPeople({ liveBy: (z) => void told.push(z) });
  try {
    const here = await until(() => two.room.members!.a.tz, "Ana's zone is known");
    expect(told).toEqual([here]);
    const away = await two.page("a", { zone: EARLY });
    away.fire("window", "pointerdown");
    const ben = await two.page("b", { zone: "America/Lima" });
    ben.fire("window", "pointerdown");
    await until(() => two.room.members!.b.tz === "America/Lima", "Ben's zone is known");
    await until(() => two.room.members!.a.tz === EARLY, "Ana's new zone is known");
    expect(told).toEqual([here, EARLY]);
  } finally {
    await two.stop();
  }
});
