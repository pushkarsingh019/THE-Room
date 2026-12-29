// The record player with its sound, in real browsers: two people, a pretend Music, and nothing that comes out of a
// loudspeaker. Every second of a song has a tick in it, so it can be told when each of them hears what.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { join } from "node:path";
import { enter, shots, until, wait } from "./helpers.mjs";
import { about, apart, bringFilm, deafChrome, deafWebkit, down, film, holes, listening, loudness, music, needle, putOn, quiet, roomWithMusic, ticks, worst } from "./pretend-music.mjs";

const ear = { prepare: listening };
/** Two seconds behind Music, and a little more for the way through the loudspeaker. */
const heardSince = async (page, more = 700) => (await music(page)).on.began + 2000 + more;

let chrome;
before(async () => void (chrome = await deafChrome()));
after(() => chrome?.close());
const errors = (...them) => assert.deepEqual(them.flatMap((d) => d.errors), []);

describe("a record that is put on", () => {
  let room, kit, a, b;
  before(async () => {
    [room, kit] = await Promise.all([roomWithMusic(), deafWebkit()]);
    a = await enter(chrome, room.links.a, ear);
    b = await enter(kit, room.links.b, ear);
    await a.page.mouse.click(5, 5);
    await b.page.mouse.click(5, 5);
  });
  after(async () => {
    await a?.context.close();
    await kit?.close();
    await room?.server.stop({ wipe: true });
  });

  test("is heard by both at the same moment, in Chrome and in Safari's engine, without a gap", async () => {
    await putOn(b.page, "Paper Boats");
    for (const d of [a, b]) await down(d.page);
    assert.equal((await music(a.page)).on.by, "b", "Ana is told who put it on");
    const since = await heardSince(a.page);
    await wait(since + 6500 - Date.now());
    const list = await apart(a.page, b.page, since);
    assert.ok(list.length >= 5, `both hear the ticks: ${about(list)}`);
    assert.ok(worst(list) < 40, `less than 40 ms apart: ${about(list)}`);
    for (const d of [a, b]) assert.deepEqual(await holes(d.page, since), { count: 0, all: 0 });
    const began = (await music(a.page)).on.began;
    assert.ok(quiet(await loudness(a.page, began, began + 1700)), "and nothing before the arm is down");
    errors(a, b);
  });

  test("either can lift the needle, and it goes on from there", async () => {
    await a.page.evaluate(() => window.__askMusic({ do: "lift" }));
    const at = Date.now();
    for (const d of [a, b]) await until(async () => (await needle(d.page)) === "up", "the needle is up");
    await wait(1200);
    for (const d of [a, b]) assert.ok(quiet(await loudness(d.page, at + 500)), "it is quiet at once, not two seconds later");
    const stood = (await music(a.page)).on.at;
    assert.ok(stood > 6 && stood < 12, `it stands where it was heard last: ${stood}`);
    await b.page.evaluate(() => window.__askMusic({ do: "lower" }));
    for (const d of [a, b]) await down(d.page);
    const { on } = await music(b.page);
    assert.ok(Math.abs(Date.now() - on.began - stood * 1000) < 1500, "and goes on from there");
    await wait(4500);
    const list = await apart(a.page, b.page, Date.now() - 2200);
    assert.ok(list.length >= 1 && worst(list) < 40, about(list));
  });

  test("somebody leaves: it goes on for whoever stays, and comes back in step", async () => {
    await b.context.close();
    const at = Date.now();
    await wait(1500);
    assert.deepEqual(await holes(a.page, at), { count: 0, all: 0 });
    b = await enter(kit, room.links.b, ear);
    await b.page.mouse.click(5, 5);
    await until(async () => (await ticks(b.page)).length >= 3, "Ben hears it again", 9000);
    const list = await apart(a.page, b.page);
    assert.ok(worst(list) < 40, about(list));
  });

  test("everybody leaves: it stops, and is not on when they come back", async () => {
    await a.context.close();
    await b.context.close();
    await wait(9000);
    a = await enter(chrome, room.links.a, ear);
    await wait(300);
    assert.equal((await music(a.page)).on, null);
  });
});

describe("a film", () => {
  let room, a, b;
  before(async () => {
    room = await roomWithMusic();
    a = await enter(chrome, room.links.a, ear);
    b = await enter(chrome, room.links.b, ear);
    await putOn(a.page, "Winter Coat");
    await down(b.page);
  });
  after(async () => {
    for (const d of [a, b]) await d?.context.close();
    await room?.server.stop({ wipe: true });
  });

  test("stops the record, which waits until it is over", async () => {
    await until(async () => (await ticks(b.page)).length >= 1, "it plays", 9000);
    await bringFilm(a.page);
    await wait(500);
    assert.equal(await needle(b.page), "down", "a film that is only standing there does not stop it");
    await film(a.page, true);
    for (const d of [a, b]) await until(async () => (await needle(d.page)) === "up", "the needle is up");
    const at = Date.now();
    await wait(900);
    for (const d of [a, b]) assert.ok(quiet(await loudness(d.page, at + 300)));
    await b.page.evaluate(() => window.__askMusic({ do: "lower" }));
    await until(async () => (await music(b.page)).no === "film", "Ben is told why it stays up");
    assert.equal((await music(a.page)).trouble, null, "and only Ben");
    await film(a.page, false);
    await wait(400);
    assert.equal(await needle(a.page), "up", "it does not go on by itself");
    await b.page.evaluate(() => window.__askMusic({ do: "lower" }));
    await down(a.page);
  });
});

describe("one song after another", () => {
  let room, a, b;
  before(async () => {
    room = await roomWithMusic({ PRETEND_SECS: "5", PRETEND_GOES_ON: "1" });
    a = await enter(chrome, room.links.a, ear);
    b = await enter(chrome, room.links.b, ear);
  });
  after(async () => {
    for (const d of [a, b]) await d?.context.close();
    await room?.server.stop({ wipe: true });
  });

  test("the record plays to its end; what Music would go on to by itself is never heard when that is switched off", async () => {
    await a.page.evaluate(() => window.__askMusic({ do: "endless", on: false }));
    await until(async () => (await music(b.page)).ends, "Ben knows it, too");
    await putOn(a.page, "Second Breakfast", 2); // the last two of its songs
    await down(b.page);
    const since = await heardSince(b.page, 0);
    await until(async () => (await music(b.page)).on.n === 3, "the next song", 12_000);
    assert.equal((await music(b.page)).on.song.name, "Crossword");
    // (it is shown when it is heard, and not when Music begins it)
    assert.ok(Date.now() - (await music(b.page)).on.began > 1900);
    await until(async () => (await needle(b.page)) === "over", "it is over", 12_000);
    const end = Date.now();
    await wait(2500);
    for (const d of [a, b]) {
      const all = await loudness(d.page, since, end);
      assert.ok(all.rms > 0.01, "both songs were heard");
      const { whistle } = await loudness(d.page, since - 2000);
      assert.ok(whistle < 0.02, `and nothing else: ${whistle}`);
      assert.ok(quiet(await loudness(d.page, end + 300)), "then it is quiet");
      assert.equal(await needle(d.page), "over");
    }
    assert.ok((await ticks(b.page)).length >= 8, "with nearly every second of both");
    errors(a, b);
  });

  test("and with the switch on, what Music goes on to is heard by both, without a gap, and the panel says that it came by itself", async () => {
    await b.page.locator(".drawer-btn").click();
    await b.page.locator(".drawer").getByRole("button", { name: "records" }).click();
    const more = b.page.getByRole("switch", { name: "the music goes on" });
    assert.equal(await more.getAttribute("aria-checked"), "false");
    await more.click();
    await until(async () => (await more.getAttribute("aria-checked")) === "true" && !(await music(a.page)).ends, "it is on for both");
    await putOn(a.page, "Second Breakfast", 3);
    await down(b.page);
    const since = await heardSince(b.page);
    await until(async () => (await music(b.page)).on.came, "something came by itself", 12_000);
    const { on } = await music(b.page);
    assert.deepEqual([on.song.name, on.needle, on.next, on.back], ["Something Nobody Asked For", "down", true, true]);
    await b.page.locator(".on-now", { hasText: "Something Nobody Asked For" }).getByText("came by itself").waitFor();
    await b.page.screenshot({ path: join(shots, "records-goes-on.png") });
    await wait(on.began + 2000 + 2500 - Date.now());
    for (const d of [a, b]) {
      assert.ok((await loudness(d.page, on.began + 2300, on.began + 4000)).whistle > 0.2, "it is heard");
      const { all } = await holes(d.page, since, 1e-5, on.began + 4000);
      assert.ok(all < 700, `with no more than the rest between two songs: ${all}`);
    }
    // back is to what they had put on, and the player is in reach the whole time
    await b.page.locator(".on-now").getByRole("button", { name: "the song before" }).click();
    await until(async () => (await music(b.page)).on.song.name === "Crossword" && (await needle(b.page)) === "down", "back at the record", 9000);
    errors(a, b);
  });
});
