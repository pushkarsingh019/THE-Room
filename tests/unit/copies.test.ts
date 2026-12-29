// The copies kept of the room: what "erase for good" does to them, and the way back when a new release fails.
import { afterEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startRoom, type Room, type RoomConfig } from "../../src/server/room";
import { SCHEMA } from "../../src/shared/doc";
import { until } from "./two-people";

const DAY = 24 * 3600 * 1000;
const dirs: string[] = [];
let room: Room | null = null;
const temp = () => {
  const d = mkdtempSync(join(tmpdir(), "room-copies-"));
  dirs.push(d);
  return d;
};
afterEach(async () => {
  await room?.stop().catch(() => {});
  room = null;
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
async function start(data: string, cfg: Partial<RoomConfig> = {}) {
  await room?.stop();
  room = await startRoom({ data, dist: join(data, "dist"), port: 0, actPort: 0, quiet: true, build: "test", ...cfg });
  if (!room.members) room.setUp({ a: { name: "Ana" }, b: { name: "Ben" } });
  return room;
}
/** Send changes as Ana would, and wait until they are saved. */
async function change(ops: any[]) {
  const base = `http://127.0.0.1:${room!.port}`;
  const ws = new WebSocket(`${base.replace("http", "ws")}/ws`, { headers: { cookie: `room=${room!.members!.a.key}`, origin: base } } as any);
  await new Promise((ok) => (ws.onopen = ok));
  const saved = new Promise<void>((ok) => (ws.onmessage = (e) => JSON.parse(String(e.data)).t === "ack" && ok()));
  ws.send(JSON.stringify({ t: "ops", cid: `copies:${Math.random().toString(36).slice(2)}`, ops }));
  await saved;
  ws.close();
}
const note = (id: string, text: string) => ({ op: "put", obj: { id, type: "note", x: 100, y: 100, w: 200, h: 180, rot: 0, props: { text, paper: 1 } } });
/** Every file under a folder in which these words can be read. */
const filesWith = (dir: string, words: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? filesWith(join(dir, f.name), words) : readFileSync(join(dir, f.name)).includes(words) ? [f.name] : []));
/** The room has been through all its copies. */
const forgotten = () => until(() => !room!.store.db.query("SELECT 1 FROM to_forget").get(), "every copy has been gone through");
const schemaIn = (file: string) => {
  const db = new Database(file, { readonly: true });
  try {
    return JSON.parse((db.query("SELECT value FROM kv WHERE key = 'doc'").get() as any).value).schema;
  } finally {
    db.close();
  }
};

describe("erasing for good", () => {
  const SECRET = "please forget i ever said this";

  test("takes the words out of every file there is, and leaves the rest of each copy alone", async () => {
    const data = temp();
    let now = Date.now() - 4 * DAY;
    await start(data, { now: () => now });
    await change([note("secret", SECRET), note("kept", "this stays")]);
    for (let night = 0; night < 3; night++) {
      now += DAY;
      await start(data, { now: () => now });
    }
    expect(filesWith(data, SECRET).length).toBeGreaterThan(3);
    await change([{ op: "erase", id: "secret" }]);
    await forgotten();
    expect(filesWith(data, SECRET)).toEqual([]);
    expect(readdirSync(join(data, "backups")).length).toBe(3); // one for each night
    for (const f of readdirSync(join(data, "backups"))) {
      const db = new Database(join(data, "backups", f), { readonly: true });
      expect(JSON.parse((db.query("SELECT value FROM kv WHERE key = 'doc'").get() as any).value).objects.kept.props.text).toBe("this stays");
      db.close();
    }
  });

  test("is finished the next time, if the room stopped halfway", async () => {
    const data = temp();
    let now = Date.now() - 2 * DAY;
    await start(data, { now: () => now });
    await change([note("secret", SECRET)]);
    now += DAY;
    await start(data, { now: () => now });
    room!.store.forgetErased = async () => {}; // (as if it stopped just then)
    await change([{ op: "erase", id: "secret" }]);
    await start(data, { now: () => now });
    await forgotten();
    expect(filesWith(data, SECRET)).toEqual([]);
  });
});

describe("the copy of a day", () => {
  test("is the room as the evening before left it, however often it is started that day", async () => {
    const data = temp();
    const copies = join(data, "backups");
    let now = Date.now() - 2 * DAY;
    await start(data, { now: () => now });
    await change([note("ours", "from the evening before")]);
    now += DAY;
    await start(data, { now: () => now });
    const [today] = readdirSync(copies);
    for (const id of ["mess", "more"]) {
      await change([note(id, `${id}, made today`)]);
      await start(data, { now: () => now });
    }
    expect(filesWith(copies, "from the evening before").sort()).toEqual(["last-start.db", today!]);
    for (const id of ["mess", "more"]) expect(filesWith(copies, `${id}, made today`)).toEqual(["last-start.db"]);
    // what is erased for good goes from both of them
    await change([{ op: "erase", id: "ours" }]);
    await forgotten();
    expect(filesWith(data, "from the evening before")).toEqual([]);
    expect(filesWith(copies, "mess, made today")).toEqual(["last-start.db"]);
  });
});

describe("a release that changes the shape of the room", () => {
  test("first keeps a copy of it as it was, which is not cleaned up with the daily ones", async () => {
    const data = temp();
    let now = Date.now();
    await start(data, { now: () => now });
    await change([note("ours", "from before")]);
    // as an older release would have left it
    const doc = { ...JSON.parse(JSON.stringify(room!.doc)), schema: SCHEMA - 1 };
    room!.store.set("doc", JSON.stringify(doc));
    room!.store.db.close(); // (without saving it again)
    await room!.stop().catch(() => {}); // (or its clocks go on ticking behind the other tests)
    room = null;
    await start(data, { now: () => now });
    expect(room!.doc!.schema).toBe(SCHEMA);
    const copy = join(data, "backups", `before-schema-${SCHEMA}.db`);
    expect(schemaIn(copy)).toBe(SCHEMA - 1);
    for (let i = 0; i < 20; i++) room!.store.backup((now += DAY));
    expect(readdirSync(join(data, "backups")).length).toBe(15);
    expect(existsSync(copy)).toBe(true);
    // what is erased later is taken out of that one too
    await change([{ op: "erase", id: "ours" }]);
    await forgotten();
    expect(filesWith(data, "from before")).toEqual([]);
  });

  test("a room that is given its furniture keeps a copy without it, and what is erased later goes from there too", async () => {
    const data = temp();
    await start(data);
    await change([note("ours", "from before")]);
    // as a release from before there was furniture would have left it
    const doc = JSON.parse(JSON.stringify(room!.doc));
    delete doc.furnished;
    for (const o of Object.values<any>(doc.objects)) if (o.type === "piece") delete doc.objects[o.id];
    room!.store.set("doc", JSON.stringify(doc));
    room!.store.db.close();
    await room!.stop().catch(() => {});
    room = null;
    await start(data);
    expect(Object.values(room!.doc!.objects).filter((o) => o.type === "piece").length).toBeGreaterThan(0);
    const copy = join(data, "backups/before-furniture.db");
    const db = new Database(copy, { readonly: true });
    const kept = JSON.parse(db.query<{ value: string }, []>("SELECT value FROM kv WHERE key = 'doc'").get()!.value);
    db.close();
    expect(kept).toEqual(doc);
    await change([{ op: "erase", id: "ours" }]);
    await forgotten();
    expect(filesWith(data, "from before")).toEqual([]);
    expect(existsSync(copy)).toBe(true);
  });

  test("an ordinary start keeps no such copy", async () => {
    const data = temp();
    await start(data);
    await start(data);
    expect(readdirSync(join(data, "backups")).filter((f) => f.startsWith("before"))).toEqual([]);
  });
});

describe("going back to the release before, in deploy.sh", () => {
  const script = readFileSync(join(import.meta.dir, "../../scripts/deploy.sh"), "utf8");
  /** One function out of the script. The script itself is never run: it would touch the room that is really in use. */
  const fn = (name: string) => {
    const found = script.match(new RegExp(`^${name}\\(\\) \\{\\n[\\s\\S]*?^\\}$`, "m"));
    if (!found) throw new Error(`no ${name}() in deploy.sh`);
    return found[0];
  };

  /** A pretend home folder in which a new release has just failed, and pretend tools that only write down what they were asked. */
  function failedDeploy({ converted, copy, furnished, knows }: { converted: boolean; copy: "by this deploy" | "long ago" | null; furnished?: "by this deploy" | "long ago"; knows?: { schema: number; furniture: boolean } }) {
    const home = temp();
    const data = join(home, "data");
    const bin = join(home, "bin");
    const prev = join(home, "releases/old");
    for (const d of [join(data, "backups"), bin, join(prev, "dist"), join(home, "agents")]) mkdirSync(d, { recursive: true });
    writeFileSync(join(prev, "dist/build.txt"), "oldbuild\n");
    if (knows) {
      mkdirSync(join(prev, "src/shared"), { recursive: true });
      writeFileSync(join(prev, "src/shared/doc.ts"), `// the room\nexport const SCHEMA = ${knows.schema};\n`);
      if (knows.furniture) writeFileSync(join(prev, "src/shared/pieces.ts"), "");
    }
    writeFileSync(join(data, "room.db"), converted ? "new shape" : "old shape");
    writeFileSync(join(data, "room.db-wal"), "new shape, last changes");
    writeFileSync(join(home, "started"), "");
    utimesSync(join(home, "started"), new Date(Date.now() - 10_000), new Date(Date.now() - 10_000));
    if (copy) {
      writeFileSync(join(data, "backups/before-schema-4.db"), "old shape");
      if (copy === "long ago") utimesSync(join(data, "backups/before-schema-4.db"), new Date(Date.now() - DAY), new Date(Date.now() - DAY));
    }
    if (furnished) {
      writeFileSync(join(data, "backups/before-furniture.db"), "old shape, bare");
      if (furnished === "long ago") utimesSync(join(data, "backups/before-furniture.db"), new Date(Date.now() - DAY), new Date(Date.now() - DAY));
    }
    const tool = (name: string, body: string) => {
      writeFileSync(join(bin, name), `#!/bin/bash\necho "${name} $*" >> "${home}/asked"\n${body}\n`);
      chmodSync(join(bin, name), 0o755);
    };
    tool("launchctl", '[ "$1" != print ]'); // "print" of a service that is gone fails
    tool("tailscale", "exit 1");
    tool("sleep", "exit 0");
    // the old release only answers if it can read the room
    tool("curl", `grep -q "old shape" "${data}/room.db" && printf 'HTTP/1.1 200 OK\\r\\nx-room-build: oldbuild\\r\\n'`);
    const run = [
      "set -Eeuo pipefail",
      `HOME_DIR="${home}"; DATA="${data}"; AGENTS="${home}/agents"; LOGS="${home}/logs"; DEPLOY_START="${home}/started"`,
      `PREV_REL="${prev}"; PREV_ROOM_PLIST=""; PREV_TURN_PLIST=""; PREV_TURN_CONF=""; PREV_ROOM_PORT=1; PREV_ROOM_ACT_PORT=2`,
      'ROOM_LABEL=test.room; TURN_LABEL=test.relay; UID_NUM=0; STAMP=new; BUILD_ID=newbuild; ROLLBACK_ARMED=1',
      ...["check_build", "reload", "came_up", "old_room_copy", "unfurnished_copy", "put_room_back", "rollback"].map(fn),
      "rollback",
    ].join("\n");
    const res = Bun.spawnSync(["/bin/bash", "-c", run], { env: { PATH: `${bin}:/usr/bin:/bin`, HOME: home } });
    const asides = readdirSync(data).filter((f) => f.startsWith("room-from-failed-release"));
    return { said: res.stderr.toString(), code: res.exitCode, now: readFileSync(join(data, "room.db"), "utf8"), asides: asides.map((d) => readdirSync(join(data, d)).sort()), wal: existsSync(join(data, "room.db-wal")) };
  }

  test("puts the room back as it was when the failed release had changed its shape, and throws nothing away", () => {
    const r = failedDeploy({ converted: true, copy: "by this deploy" });
    expect(r.said).toContain("up again, as it was");
    expect(r.now).toBe("old shape");
    expect(r.wal).toBe(false); // the last changes of the new one do not belong to the old one
    expect(r.asides).toEqual([["room.db", "room.db-wal"]]);
    expect(r.code).toBe(0);
  });

  test("leaves the room alone when the old release can read it", () => {
    const r = failedDeploy({ converted: false, copy: "by this deploy" });
    expect(r.said).toContain("up again, as it was");
    expect([r.now, r.wal, r.asides]).toEqual(["old shape", true, []]);
  });

  test("puts the room back without its furniture, which the old release would show as white cards", () => {
    const r = failedDeploy({ converted: false, copy: null, furnished: "by this deploy" });
    expect(r.said).toContain("up again, as it was");
    expect([r.now, r.wal, r.asides]).toEqual(["old shape, bare", false, [["room.db", "room.db-wal"]]]);
    // (it has been furnished for a while, and what happened in it since is worth more)
    const later = failedDeploy({ converted: false, copy: null, furnished: "long ago" });
    expect([later.now, later.asides]).toEqual(["old shape", []]);
  });

  test("a copy that only looks new, because something was erased from it just now, stays where it is", () => {
    // the release before knew the furniture and this shape already: both copies are from long before it, whatever their date
    const knows = { schema: SCHEMA + 1, furniture: true };
    const r = failedDeploy({ converted: false, copy: "by this deploy", furnished: "by this deploy", knows });
    expect(r.said).toContain("up again, as it was");
    expect([r.now, r.wal, r.asides]).toEqual(["old shape", true, []]);
    // and also when it does not come up, for some other reason
    const down = failedDeploy({ converted: true, copy: "by this deploy", furnished: "by this deploy", knows });
    expect(down.said).toContain("does not come up either");
    expect([down.now, down.asides]).toEqual(["new shape", []]);
    // one that knew neither still gets its room back
    const older = failedDeploy({ converted: true, copy: "by this deploy", knows: { schema: SCHEMA, furniture: false } });
    expect([older.now, older.asides.length]).toEqual(["old shape", 1]);
  });

  test("never puts back a copy from some earlier time", () => {
    for (const copy of ["long ago", null] as const) {
      const r = failedDeploy({ converted: true, copy });
      expect(r.said).toContain("does not come up either");
      expect([r.now, r.asides]).toEqual(["new shape", []]);
    }
  });
});
