// The record player when things are not as they should be: a poor line, no Music, a helper that dies, a browser that
// wants to be touched first. (See records.test.mjs for when they are.)
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { enter, tempDir, until, wait } from "./helpers.mjs";
import { by, line } from "./line.mjs";
import { about, apart, deafChrome, deafWebkit, down, firstHeard, holes, holdUp, listening, loudness, music, needle, peak, putOn, quiet, roomWithMusic, settled, ticks, worst } from "./pretend-music.mjs";

const ear = { prepare: listening };
/** Two seconds behind Music, and a little more for the way through the loudspeaker. */
const heardSince = async (page, more = 700) => (await music(page)).on.began + 2000 + more;

let chrome;
before(async () => void (chrome = await deafChrome()));
after(() => chrome?.close());
const errors = (...them) => assert.deepEqual(them.flatMap((d) => d.errors), []);

describe("a poor line", () => {
  let room, slow, a, b;
  before(async () => {
    room = await roomWithMusic();
    slow = await line(room.server.port, 140);
    a = await enter(chrome, room.links.a, ear);
    b = await enter(chrome, by(room.links.b, slow), ear);
    await Promise.all([a, b].map((d) => settled(d.page)));
    await putOn(a.page, "Blue Hour");
    for (const d of [a, b]) await down(d.page);
  });
  after(async () => {
    for (const d of [a, b]) await d?.context.close();
    slow?.close();
    await room?.server.stop({ wipe: true });
  });

  test("far away, it is still the same moment", async () => {
    const since = await heardSince(a.page);
    await wait(since + 4500 - Date.now());
    const list = await apart(a.page, b.page, since);
    assert.ok(list.length >= 3 && worst(list) < 40, about(list));
    assert.deepEqual(await holes(b.page, since), { count: 0, all: 0 });
  });

  test("a line that stops for a second is not noticed", async () => {
    const at = Date.now();
    slow.hush();
    await wait(1000);
    slow.resume();
    await wait(2200);
    assert.deepEqual(await holes(b.page, at), { count: 0, all: 0 });
  });

  test("one that stops for longer leaves a gap, and then it is in step again; the other hears nothing of it", async () => {
    const at = Date.now();
    slow.hush();
    await wait(3500);
    slow.resume();
    const again = Date.now() + 3300; // (what was lost would have been heard two seconds from now)
    await wait(6200);
    assert.ok((await holes(b.page, at)).all > 500, "there was a gap");
    assert.deepEqual(await holes(b.page, again), { count: 0, all: 0 });
    assert.deepEqual(await holes(a.page, at), { count: 0, all: 0 });
    const list = await apart(a.page, b.page, again);
    assert.ok(list.length >= 2 && worst(list) < 40, about(list));
  });

  test("one that breaks is made again by itself", async () => {
    slow.cut();
    await wait(700);
    slow.resume();
    const again = Date.now() + 4500;
    await wait(7500);
    const list = await apart(a.page, b.page, again);
    assert.ok(list.length >= 2 && worst(list) < 40, about(list));
    assert.deepEqual(await holes(b.page, again), { count: 0, all: 0 });
  });
});

test("pages that are held up, 300 ms in every frame: not a note is missing, both are in step, and a lift is a lift", async () => {
  const [room, kit] = await Promise.all([roomWithMusic(), deafWebkit()]);
  try {
    const [a, b] = await Promise.all([enter(chrome, room.links.a, ear), enter(kit, room.links.b, ear)]);
    await Promise.all([a, b].map((d) => settled(d.page)));
    for (const d of [a, b]) {
      d.page.setDefaultTimeout(20_000);
      await d.page.mouse.click(5, 5);
      await holdUp(d.page, 300);
    }
    await putOn(b.page, "Paper Boats");
    for (const d of [a, b]) await down(d.page);
    const since = (await music(a.page)).on.began + 6000; // (while the record is being put on, Safari's engine has more to paint, and is held up for two seconds at once)
    await wait(since + 7000 - Date.now());
    // (the moment at which the page had the time to pass it on, which is not the moment of the press)
    const lifted = await a.page.evaluate(() => (window.__askMusic({ do: "lift" }), performance.timeOrigin + performance.now()));
    await wait(2500);
    // what was heard is only looked at afterwards: these pages were too busy to tell
    for (const d of [a, b]) await holdUp(d.page, 0);
    await wait(1000);
    for (const d of [a, b]) {
      assert.ok(quiet(await loudness(d.page, lifted + 900, lifted + 2000)), "it is quiet as soon as the needle is up");
      assert.deepEqual(await holes(d.page, since, 1e-5, lifted - 100), { count: 0, all: 0 });
    }
    const list = await apart(a.page, b.page, since);
    assert.ok(list.length >= 6 && worst(list) < 40, about(list));
    errors(a, b);
    for (const d of [a, b]) await d.context.close();
  } finally {
    await kit.close();
    await room.server.stop({ wipe: true });
  }
});

test("a line that never comes about is not waited for", async () => {
  const room = await roomWithMusic();
  try {
    const hung = async (context) => {
      await listening(context);
      await context.addInitScript(() => {
        const Real = WebSocket;
        window.__lines = [];
        delete window.Worker; // (a browser that gives the line no thread of its own: then the page looks after it)
        window.WebSocket = class extends Real {
          constructor(url) {
            const it = String(url).endsWith("/music");
            if (!it || window.__lines.push(performance.now()) > 1) return super(url);
            // (what a browser has in its hands while a network swallows everything)
            return Object.assign(Object.create(Real.prototype, { readyState: { value: 0 }, binaryType: { value: "", writable: true }, onopen: { value: null, writable: true }, onclose: { value: null, writable: true }, onerror: { value: null, writable: true }, onmessage: { value: null, writable: true }, close: { value() {} } }));
          }
        };
      });
    };
    const b = await enter(chrome, room.links.b, { prepare: hung });
    await putOn(b.page, "Marigold");
    await down(b.page);
    await until(async () => (await ticks(b.page)).length >= 2, "it is heard after all", 16_000);
    const [first, second] = await b.page.evaluate(() => window.__lines);
    assert.ok(second - first > 7000 && second - first < 9500, `another line after ${second - first} ms`);
    errors(b);
    await b.context.close();
  } finally {
    await room.server.stop({ wipe: true });
  }
});

describe("when it does not work", () => {
  const rooms = [];
  after(() => Promise.all(rooms.map((r) => r.server.stop({ wipe: true }))));
  const visit = async (env, who = "b") => {
    const room = await roomWithMusic(env);
    rooms.push(room);
    return { room, d: await enter(chrome, room.links[who], ear) };
  };
  const inWords = async (env, words) => {
    const { d } = await visit(env);
    await d.page.click(".drawer-btn");
    await d.page.getByRole("button", { name: "records", exact: true }).click();
    await d.page.locator(".records .warn").getByText(words).waitFor({ timeout: 8000 });
    assert.equal(await d.page.locator(".crate").count(), 0);
    errors(d);
    await d.context.close();
  };

  test("the panel says so, and what to do", async () => {
    await Promise.all([
      inWords({ ROOM_MUSIC: "/nowhere/Room Records.app" }, /no records here yet.*Ana has to run “bash scripts\/records\.sh”/),
      inWords({ PRETEND_SAYS: "ask" }, /not been asked yet.*Ana has to run/),
      inWords({ PRETEND_SAYS: "refused" }, /does not let the room use Music.*Automation/),
      inWords({ PRETEND_SAYS: "away" }, /does not answer just now/),
    ]);
  });

  test("Music plays and only silence comes through: after a while that is said", async () => {
    const { d } = await visit({ PRETEND_SILENT: "1" });
    await putOn(d.page, "Copper & Clay");
    await until(async () => (await music(d.page)).trouble === "silent", "it is noticed", 15_000);
    await d.page.click(".drawer-btn");
    await d.page.getByRole("button", { name: "records", exact: true }).click();
    await d.page.locator(".records .warn").getByText(/no sound comes from it/).waitFor();
    await d.context.close();
  });

  test("the helper dies in the middle of a song: it is started again, and goes on where it was", async () => {
    const dies = join(tempDir("room-dies-"), "now");
    const { d } = await visit({ PRETEND_DIES: dies });
    await putOn(d.page, "Tiny Orchestra");
    await until(async () => (await ticks(d.page)).length >= 2, "it plays", 9000);
    const was = (await music(d.page)).on;
    writeFileSync(dies, "");
    await until(() => !existsSync(dies), "it is dead", 3000);
    const at = Date.now();
    const now = await until(async () => {
      const { on } = await music(d.page);
      return on.needle === "down" && on.began !== was.began && on;
    }, "it is on again", 9000);
    const stood = at - was.began - 2000;
    assert.ok(Math.abs(at - now.began - stood) < 6000, "from where it was");
    await wait(3500);
    assert.ok((await loudness(d.page, Date.now() - 800)).rms > 0.005, "and it is heard");
    assert.equal((await music(d.page)).trouble, null);
    errors(d);
    await d.context.close();
  });

  test("a Mac that is too busy to hand over some of the sound: a moment is missing, and nothing worse", async () => {
    for (const pieces of [1, 5]) {
      const { d } = await visit({ PRETEND_SKIPS: String(pieces), PRETEND_TICKS: undefined });
      await putOn(d.page, "Night Kitchen");
      await down(d.page);
      const since = await heardSince(d.page);
      await wait(since + 5000 - Date.now());
      const loud = await peak(d.page, since);
      assert.ok(loud > 0.05 && loud < 0.5, `the loudest is ${loud}`); // (the tune itself comes to 0.35)
      const { count, all } = await holes(d.page, since, 0.004); // (what is left of a silence after it was packed and unpacked)
      const each = all / count;
      if (process.env.SAY) console.log({ pieces, count, each });
      assert.ok(count >= 4 && each < pieces * 10.7 + 4, `${count} moments of ${each.toFixed(1)} ms`);
      await d.context.close();
    }
  });

  test("the needle goes down in the middle of a song, and the owner of the Mac chooses another before it begins: that is theirs", async () => {
    const dir = tempDir("room-takes-");
    const [takes, notes] = [join(dir, "takes"), join(dir, "said")];
    const { d } = await visit({ PRETEND_TAKES: takes, PRETEND_NOTES: notes }, "a");
    await putOn(d.page, "Winter Coat");
    await down(d.page);
    await wait(4000);
    await d.page.evaluate(() => window.__askMusic({ do: "lift" }));
    await until(async () => (await needle(d.page)) === "up", "it is lifted");
    assert.ok((await music(d.page)).on.at > 1.5);
    await wait(500);
    writeFileSync(takes, ""); // (Music does not stand at that song any more)
    await until(() => !existsSync(takes), "they play something else");
    const plays = () => readFileSync(notes, "utf8").split("\n").filter((l) => l === "Play").length;
    const before = plays();
    await d.page.evaluate(() => window.__askMusic({ do: "lower" }));
    for (const end = Date.now() + 4000; plays() === before && Date.now() < end; ) await wait(10);
    writeFileSync(takes, "");
    const at = Date.now();
    await until(async () => (await needle(d.page)) === "up", "the room lets go", 5000);
    assert.ok(Date.now() - at < 3500, `at once: ${Date.now() - at} ms`);
    await until(() => readFileSync(notes, "utf8").trim().endsWith("let go"), "and it is heard on the Mac again");
    assert.equal(readFileSync(notes, "utf8").split(/Play/).at(-1).includes("Paus"), false, "their song goes on");
    await d.context.close();
  });

  test("the room closes while Music waits for a song: it is told to stop, and only then heard on the Mac again", async () => {
    const notes = join(tempDir("room-notes-"), "said");
    const { room, d } = await visit({ PRETEND_SLOW: "5", PRETEND_NOTES: notes });
    await putOn(d.page, "Tiny Orchestra");
    await until(async () => (await needle(d.page)) === "coming" && existsSync(notes), "it is on its way", 9000);
    await d.context.close();
    await room.server.stop({ wipe: true });
    const said = () => readFileSync(notes, "utf8").trim().split("\n");
    await until(() => said().at(-1) === "let go", "the helper lets go", 12_000);
    assert.deepEqual([...new Set(said())], ["Play", "Paus", "let go"]);
  });

  test("the crate stays open when the room cannot be asked for a moment", async () => {
    const { d } = await visit({});
    await d.page.click(".drawer-btn");
    await d.page.getByRole("button", { name: "records", exact: true }).click();
    await d.page.locator(".crate .standing button").first().waitFor();
    const find = d.page.locator(".crate-find input");
    const top = (await find.boundingBox()).y;
    let fail = true;
    await d.page.route("**/api/music/crate**", (r) => (fail ? r.abort() : r.continue()));
    await find.fill("tiny");
    await d.page.locator(".records .warn").getByText(/does not answer just now/).waitFor();
    assert.equal(await d.page.evaluate(() => document.activeElement.type), "search", "whoever types goes on typing");
    fail = false;
    await d.page.getByRole("button", { name: "Tiny Orchestra, Mina Okoro" }).waitFor({ timeout: 6000 });
    assert.equal(await d.page.locator(".records .warn").count(), 0);
    assert.ok(Math.abs((await find.boundingBox()).y - top) < 1, "and the field is where it was");
    // a cover that did not come is asked for again
    let missed = 0;
    await d.page.route("**/api/music/cover/**", (r) => (missed < 1 ? ((missed += 1), r.abort()) : r.continue()));
    await find.fill("honey on the radio");
    await until(() => missed === 1, "it does not come");
    await d.page.getByRole("button", { name: /^Honey on the Radio, The Evening Dials/ }).locator("img.seen").waitFor({ timeout: 9000 });
    // a page further back that cannot be had leaves the ones that are there
    await find.fill("");
    await d.page.locator(".further, .crate .standing:nth-child(20)").first().waitFor();
    const have = await d.page.locator(".crate .standing button").count();
    fail = true;
    if (await d.page.locator(".further").count()) await d.page.locator(".further").click();
    await wait(300);
    assert.equal(await d.page.locator(".crate .standing button").count(), have);
    // nor is a record gone because nobody can say just now what is on it
    let asked = 0;
    await d.page.route("**/api/music/sleeve/**", (r) => (fail ? ((asked += 1), r.fulfill({ status: 503, body: "{}" })) : r.continue()));
    await d.page.locator(".crate .standing button").nth(3).click();
    await until(() => asked >= 2, "it is asked for once more", 6000);
    await d.page.locator(".pulled .solid", { hasText: "put it on" }).waitFor();
    assert.equal(await d.page.getByText("It is not there any more.").count(), 0);
    fail = false;
    await d.page.locator(".pulled .songs button").first().waitFor({ timeout: 9000 });
    await d.context.close();
  });

  test("a sound card that counts in its own way is brought into step", async () => {
    const { d } = await visit({ PRETEND_RATE: "44100", PRETEND_OFF: "250" });
    await putOn(d.page, "Night Kitchen");
    await down(d.page);
    const { began } = (await music(d.page)).on;
    await wait(began + 11_000 - Date.now());
    const late = (await ticks(d.page)).map((t) => ((t - began + 500) % 1000) - 500);
    assert.ok(late.length >= 7 && worst(late) < 15, about(late));
    assert.ok(Math.abs(late.at(-1) - late[1]) < 4, `and stays there: ${about(late)}`);
    await d.context.close();
  });
});

describe("a browser that wants to be touched first", () => {
  test("says so, and plays when it is", async () => {
    // The browser's own rule, written out: these tests look into the page, which Chrome takes for a touch.
    const untouched = async (context) => {
      await listening(context);
      await context.addInitScript(() => {
        let touched = false;
        addEventListener("pointerdown", () => (touched = true), true);
        const Real = AudioContext;
        window.AudioContext = class extends Real {
          constructor(o) {
            super(o);
            if (!touched) void super.suspend();
          }
          resume() {
            return touched ? super.resume() : new Promise(() => {});
          }
        };
      });
    };
    const room = await roomWithMusic();
    try {
      const a = await enter(chrome, room.links.a, ear);
      const b = await enter(chrome, room.links.b, { prepare: untouched });
      await putOn(a.page, "Fieldnotes");
      const tap = b.page.getByRole("button", { name: "tap to hear the record" });
      await tap.waitFor({ timeout: 9000 });
      await wait(2500); // (the record has been playing for the other one all the while)
      const tapped = Date.now();
      await tap.click();
      await until(async () => (await music(b.page)).player.state === "running", "it plays");
      await tap.waitFor({ state: "detached" });
      const after = await until(async () => Number.isFinite(await firstHeard(b.page, tapped)) && firstHeard(b.page, tapped), "it is heard", 5000);
      if (process.env.SAY) console.log({ after });
      assert.ok(after < 1900, `at once, and not two seconds later: ${Math.round(after)} ms`);
      await until(async () => (await ticks(b.page)).length >= 2, "and is heard", 9000);
      const list = await apart(a.page, b.page);
      assert.ok(worst(list) < 40, about(list));
      for (const d of [a, b]) await d.context.close();
    } finally {
      await room.server.stop({ wipe: true });
    }
  });
});
