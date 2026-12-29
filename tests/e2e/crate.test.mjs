// The crate of records: looking through it, pulling one out and putting it on, with a mouse, with the keys, on a phone.
import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { enter, noting, objects, shots, until, wait } from "./helpers.mjs";
import { deafChrome, deafWebkit, down, holes, listening, loudness, music, needle, putOn, roomWithMusic } from "./pretend-music.mjs";

mkdirSync(shots, { recursive: true });
let chrome, room;
before(async () => {
  [chrome, room] = await Promise.all([deafChrome(), roomWithMusic({ PRETEND_TICKS: "" })]);
});
after(async () => {
  await chrome?.close();
  await room?.server.stop({ wipe: true });
});
// (when the picture of the room is lost to a Mac that has too many of them open, the page starts again, and the panel with it)
const open = async (d, tries = 1) => {
  await d.page.click(".drawer-btn");
  await d.page.getByRole("button", { name: "records", exact: true }).click();
  await d.page.waitForSelector(".crate .standing button").catch((e) => (tries ? open(d, tries - 1) : Promise.reject(e)));
};
const names = (page) => page.locator(".crate .standing button").evaluateAll((l) => l.map((b) => b.getAttribute("aria-label")));

describe("the crate", () => {
  let a;
  const asked = new Set();
  before(async () => {
    a = await enter(chrome, room.links.a, { prepare: async (c) => (noting(asked)(c), listening(c)) });
    a.page.setDefaultTimeout(6000);
    a.page.on("load", () => console.log("the page has started again")); // (to be found beside whatever fails then)
    await open(a);
  });
  after(() => a?.context.close());

  test("what came lately is at the front; albums and playlists each have a shelf", async () => {
    const lately = await names(a.page);
    assert.equal(lately[0], "Low Sun, Long Shadows, Ines Halloran");
    await a.page.getByRole("button", { name: "albums" }).click();
    await until(async () => (await names(a.page))[0] !== lately[0], "another order");
    const by = (await names(a.page)).map((n) => n.split(", ").at(-1).replace(/^The /, "").toLowerCase());
    assert.deepEqual(by, [...by].sort((x, y) => x.localeCompare(y)), "by who made them, as in a shop");
    await a.page.getByRole("button", { name: "playlists" }).click();
    await until(async () => (await a.page.locator('.standing [data-sleeve^="p"]').count()) > 0, "playlists");
    await a.page.getByRole("button", { name: "lately" }).click();
    await until(async () => (await names(a.page))[0] === lately[0], "lately again");
  });

  test("everything that can be played is in it, and once only", async () => {
    const panel = a.page.locator(".panel");
    assert.equal(await a.page.locator(".further").count(), 0);
    const all = await names(a.page);
    assert.ok(all.length >= 25, `${all.length} records`);
    assert.equal(new Set(await a.page.locator(".standing [data-sleeve]").evaluateAll((l) => l.map((x) => x.dataset.sleeve))).size, all.length, "none of them twice");
    assert.ok(!all.some((n) => /Trains|Taken Down/.test(n)), "no films, and nothing that cannot be played");
    await panel.evaluate((e) => e.scrollTo(0, 0));
  });

  test("a record without a cover wears a paper sleeve with its name", async () => {
    await a.page.locator(".crate-find input").fill("garden");
    const it = a.page.getByRole("button", { name: /A Map of the Garden/ });
    await it.waitFor();
    await wait(600);
    assert.equal(await it.locator("img.seen").count(), 0);
    assert.match(await it.locator(".face-name").textContent(), /A Map of the Garden/);
    await a.page.locator(".crate-find input").fill("paper boats");
    await a.page.getByRole("button", { name: /^Paper Boats/ }).first().locator("img.seen").waitFor();
  });

  test("a song is found by its name and by who plays it, and what is not there is said plainly", async () => {
    const find = a.page.locator(".crate-find input");
    await find.fill("lost glove");
    await a.page.getByRole("button", { name: "Lost Glove, the song, Esme Calloway" }).waitFor();
    await find.fill("something by the beatles");
    const says = a.page.locator(".hint.only");
    await says.getByText("Nothing in Ana's own library is called that.").waitFor();
    await says.getByText("Nothing else in Apple Music is called that.").waitFor();
    await find.fill("");
  });

  test("a double click puts it on, and does not lift the needle again", async () => {
    await a.page.locator(".crate-find input").fill("half moon");
    await a.page.getByRole("button", { name: /^Half Moon Bay Hotel/ }).click();
    await a.page.getByRole("button", { name: "put it on", exact: true }).dblclick();
    await down(a.page);
    await wait(500);
    assert.equal(await needle(a.page), "down");
    await a.page.getByRole("button", { name: "lift the needle" }).click();
    await until(async () => (await needle(a.page)) === "up", "one click lifts it");
    await a.page.getByRole("button", { name: "back to the crate" }).click();
    await a.page.locator(".crate-find input").fill("");
  });

  test("with the keys alone: pull one out, put it on, lift the needle, and go back to where it stood", async () => {
    await until(async () => (await names(a.page)).length > 20, "the whole crate again");
    const third = a.page.locator(".crate .standing button").nth(2);
    await third.focus();
    const name = await third.getAttribute("data-sleeve");
    await a.page.keyboard.press("Enter");
    await a.page.locator(".pulled").waitFor();
    assert.equal(await a.page.evaluate(() => document.activeElement.textContent), "put it on");
    await a.page.keyboard.press("Enter");
    await down(a.page);
    assert.equal((await music(a.page)).on.sleeve.id, name);
    assert.equal(await a.page.evaluate(() => document.activeElement.textContent), "lift the needle");
    await a.page.keyboard.press("Enter");
    await until(async () => (await music(a.page)).on.needle === "up", "the needle is up");
    const here = () => a.page.evaluate(() => document.activeElement.getAttribute("aria-label"));
    for (let i = 0; i < 8 && (await here()) !== "back to the crate"; i++) await a.page.keyboard.press("Shift+Tab");
    await a.page.keyboard.press("Enter");
    await a.page.locator(".crate").waitFor();
    assert.equal(await a.page.evaluate(() => document.activeElement.dataset.sleeve), name);
  });

  test("a key that is held down goes on through the songs, and presses only once", async () => {
    await a.page.locator(".crate .standing button").nth(1).click();
    assert.equal(await a.page.evaluate(() => document.activeElement.textContent), "put it on");
    await a.page.evaluate(() => {
      window.keys = [];
      window.addEventListener("keydown", (e) => window.keys.push([e.key, e.repeat, e.defaultPrevented].join(" ")));
    });
    for (const key of ["ArrowDown", "PageDown", "Enter"]) {
      for (let i = 0; i < 3; i++) await a.page.keyboard.down(key); // (down again without having come up: it is held)
      if (key === "Enter") await down(a.page);
      if (key === "Enter") for (let i = 0; i < 3; i++) await a.page.keyboard.down(key);
      await a.page.keyboard.up(key);
    }
    const keys = await a.page.evaluate(() => window.keys);
    assert.deepEqual([...new Set(keys)], ["ArrowDown false false", "ArrowDown true false", "PageDown false false", "PageDown true false", "Enter false false", "Enter true true"]);
    await wait(300);
    assert.equal(await needle(a.page), "down", "it was put on, and not lifted again");
    await a.page.getByRole("button", { name: "back to the crate" }).click();
  });

  test("a song can be put on by itself, and the strip says what is on and who put it on", async () => {
    await a.page.locator(".crate-find input").fill("tiny orchestra");
    await a.page.getByRole("button", { name: "Tiny Orchestra, Mina Okoro" }).click();
    await a.page.getByRole("button", { name: "put it on from Clockwork" }).click();
    await down(a.page);
    await a.page.getByRole("button", { name: "back to the crate" }).click();
    const strip = a.page.locator(".on-now");
    await until(async () => /Clockwork.*Mina Okoro.*Tiny Orchestra.*of \d:\d\d.*you put it on/s.test(await strip.textContent()), "what is on");
    await strip.getByRole("button", { name: "next song" }).click();
    await until(async () => (await music(a.page)).on.song.name === "March of the Buttons", "the next song");
    await a.page.locator(".crate-find input").fill("");
  });

  test("nothing in all of this was asked of anybody but the room, and the room keeps none of it", async () => {
    const others = [...asked].filter((u) => /^(https?|wss?):/.test(u) && new URL(u).hostname !== "127.0.0.1");
    assert.deepEqual(others, []);
    assert.deepEqual(a.errors, []);
    await wait(1200); // (it writes things down a moment after they happen)
    const files = (dir) => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]));
    for (const f of files(room.server.data)) assert.doesNotMatch(readFileSync(f, "latin1"), /Tiny Orchestra|Clockwork|Mina Okoro|OpusHead/, f);
    assert.doesNotMatch(room.server.log(), /Tiny Orchestra|Clockwork|Mina Okoro/);
  });
});

describe("the two of them", () => {
  let a, phone;
  before(async () => {
    a = await enter(chrome, room.links.a, { prepare: listening });
    phone = await enter(chrome, room.links.b, { prepare: listening, viewport: { width: 390, height: 844 }, touch: true });
  });
  after(async () => {
    for (const d of [a, phone]) await d?.context.close();
  });

  test("how loud it is, is a matter for each of them, and is remembered", async () => {
    await putOn(a.page, "Soft Machines");
    for (const d of [a, phone]) await down(d.page);
    await open(phone);
    const slider = phone.page.getByRole("slider", { name: "how loud, for you alone" });
    await slider.fill("30");
    assert.equal((await music(phone.page)).loud, 0.3);
    assert.equal((await music(a.page)).loud, 0.8, "Ana's stays as it was");
    await phone.page.reload();
    await phone.page.waitForFunction(() => window.__room?.().phase === "in");
    assert.equal((await music(phone.page)).loud, 0.3);
  });

  test("on a phone everything fits, and is large enough for a finger", async () => {
    await open(phone);
    await phone.page.waitForFunction(() => !document.querySelector(".panel").getAnimations().length); // (it is a little smaller while it opens)
    await phone.page.screenshot({ path: join(shots, "records-phone.png") });
    const wide = await phone.page.evaluate(() => {
      const p = document.querySelector(".panel").getBoundingClientRect();
      return [...document.querySelectorAll(".records *")].filter((e) => e.getBoundingClientRect().width && (e.getBoundingClientRect().right > p.right + 1 || e.getBoundingClientRect().left < p.left - 1) && !e.closest(".face, .disc")).map((e) => e.className);
    });
    assert.deepEqual(wide, []);
    const small = await phone.page.locator(".records button, .records input").evaluateAll((l) => l.map((b) => [b.textContent.slice(0, 20) || b.type, b.getBoundingClientRect()]).filter(([, r]) => r.height && r.height < 38).map(([t, r]) => `${t}: ${r.height}`));
    assert.deepEqual(small, []);
    assert.deepEqual(phone.errors, []);
  });

  test("back, pause and the next song, and how loud, are in plain sight wherever somebody is in the records", async () => {
    const seen = (d) =>
      d.page.locator(".on-now-do button, .on-now-do input").evaluateAll((l) => {
        const p = document.querySelector(".panel").getBoundingClientRect();
        return l.map((b) => {
          const r = b.getBoundingClientRect();
          const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return `${b.getAttribute("aria-label") ?? b.type}${r.top >= p.top && r.bottom <= p.bottom && b.contains(top) ? "" : " is out of sight"}`;
        });
      });
    const all = ["the song before", "pause", "next song", "range"];
    await putOn(a.page, "Tiny Orchestra", 1);
    await until(async () => (await music(a.page)).on.sleeve.title === "Tiny Orchestra", "the other record");
    for (const d of [a, phone]) await down(d.page);
    await open(a);
    if (!(await phone.page.locator(".crate").count())) await open(phone);
    for (const d of [a, phone]) {
      assert.deepEqual(await seen(d), all);
      const far = await d.page.locator(".panel").evaluate((e) => (e.scrollTo(0, 9999), e.scrollTop));
      assert.ok(far > 200, "far down in the crate");
      assert.deepEqual(await seen(d), all);
      await d.page.locator(".crate .standing button").last().click();
      await d.page.locator(".pulled").waitFor();
      assert.deepEqual(await seen(d), all, "and with another record in the hand");
    }
    const strip = phone.page.locator(".on-now");
    const song = async () => (await music(phone.page)).on.n;
    assert.equal(await song(), 1);
    await strip.getByRole("button", { name: "next song" }).tap();
    await until(async () => (await song()) === 2, "the next one");
    await down(phone.page);
    await strip.getByRole("button", { name: "the song before" }).tap();
    await until(async () => (await song()) === 1, "and back");
    for (const d of [a, phone]) await down(d.page);
    await strip.getByRole("button", { name: "pause" }).tap();
    for (const d of [a, phone]) await until(async () => (await needle(d.page)) === "up", "it stands for both");
    await wait(400); // (two presses at once are one)
    await strip.getByRole("button", { name: "play", exact: true }).tap();
    for (const d of [a, phone]) await down(d.page);
    assert.equal(await song(), 1, "the same song goes on");
    for (const d of [a, phone]) await d.page.locator(".drawer-btn").click();
  });
});

describe("the player in the drawer", () => {
  let a, phone;
  const where = async (d) => ((await objects(d.page)).find((o) => o.type === "piece" && o.props.kind === "record-player").boxed ? "away" : "out");
  const both = (is) => Promise.all([a, phone].map((d) => until(async () => (await where(d)) === is, `it is ${is}`)));
  const little = (d) => d.page.locator(".drawer-btn .in-the-drawer");
  before(async () => {
    a = await enter(chrome, room.links.a, { prepare: listening });
    phone = await enter(chrome, room.links.b, { prepare: listening, viewport: { width: 390, height: 844 }, touch: true });
    for (const d of [a, phone]) await d.page.mouse.click(5, 5);
    if ((await needle(a.page)) === "down") await a.page.evaluate(() => window.__askMusic({ do: "lift" }));
    await until(async () => (await needle(a.page)) !== "down", "it is quiet");
  });
  after(async () => {
    for (const d of [a, phone]) await d?.context.close();
  });

  test("it can be put away and got out while nothing plays, and nothing more is shown than that", async () => {
    await open(a);
    await a.page.getByRole("button", { name: "put it in the drawer" }).click();
    await both("away");
    for (const d of [a, phone]) assert.equal(await little(d).count(), 0);
    assert.equal(await a.page.locator(".drawer-btn").getAttribute("aria-label"), "drawer");
    await a.page.getByRole("button", { name: "put it on the table" }).click();
    await both("out");
  });

  test("whoever puts it away, the record plays on without a gap, turns on the drawer's button, and one undo gets it out again", async () => {
    await putOn(a.page, "Tiny Orchestra");
    for (const d of [a, phone]) await down(d.page);
    await wait(2500);
    const since = Date.now() - 200;
    const { began } = (await music(a.page)).on;
    for (const d of [a, phone]) assert.equal(await little(d).count(), 0, "the player is there to be seen");
    // the one who put it on
    await a.page.getByRole("button", { name: "put it in the drawer" }).click();
    await both("away");
    const sleeve = async (d) => (await objects(d.page)).find((o) => o.type === "piece" && o.props.kind === "record-sleeve");
    for (const d of [a, phone]) assert.ok((await sleeve(d)).boxed, "and its sleeve with it");
    for (const d of [a, phone]) await little(d).locator("img.seen").waitFor();
    assert.match(await phone.page.locator(".drawer-btn").getAttribute("aria-label"), /^drawer, .+ is on$/);
    await phone.page.screenshot({ path: join(shots, "records-in-the-drawer-phone.png") });
    // the other one, by way of the little record
    await phone.page.locator(".drawer-btn").tap();
    await phone.page.getByRole("button", { name: "pause" }).waitFor();
    await phone.page.getByRole("button", { name: "put it on the table" }).tap();
    await both("out");
    for (const d of [a, phone]) await little(d).waitFor({ state: "detached" });
    for (const d of [a, phone]) assert.equal((await sleeve(d)).boxed, null, "the sleeve as well");
    await phone.page.getByRole("button", { name: "put it in the drawer" }).tap();
    await both("away");
    // and undone, by the one who had put it away first: hers is taken back
    await a.page.getByRole("button", { name: "put it on the table" }).click();
    await both("out");
    await a.page.locator(".drawer-btn").click();
    await a.page.keyboard.press("ControlOrMeta+z");
    await both("away");
    await wait(1500);
    for (const d of [a, phone]) {
      assert.deepEqual(await holes(d.page, since), { count: 0, all: 0 });
      const { on } = await music(d.page);
      assert.deepEqual([on.needle, on.began], ["down", began], "the needle has not been up");
      assert.deepEqual(d.errors, []);
    }
  });

  test("somebody who comes in while it is put away hears it and finds the controls, and it stands still for those who want that", async () => {
    await both("away");
    if ((await needle(a.page)) !== "down") await putOn(a.page, "Paper Boats");
    await phone.context.close();
    phone = await enter(chrome, room.links.b, { prepare: listening, viewport: { width: 390, height: 844 }, touch: true });
    await phone.page.mouse.click(5, 5);
    await down(phone.page);
    const at = Date.now();
    await wait(3000);
    assert.ok((await loudness(phone.page, at + 1500)).rms > 0.005, "he hears it");
    const turning = () => little(phone).evaluate((e) => e.getAnimations({ subtree: true }).filter((x) => x.playState === "running").length);
    assert.equal(await turning(), 1);
    await phone.page.emulateMedia({ reducedMotion: "reduce" });
    assert.equal(await turning(), 0);
    await phone.page.locator(".drawer-btn").tap();
    await phone.page.getByRole("button", { name: "pause" }).tap();
    for (const d of [a, phone]) await until(async () => (await needle(d.page)) === "up", "the needle is up");
    for (const d of [a, phone]) assert.equal(await little(d).count(), 0, "nothing plays, nothing is shown");
    // (and a record can be put on while the player is put away)
    await wait(400); // (two presses at once are one)
    await phone.page.getByRole("button", { name: "play", exact: true }).tap();
    for (const d of [a, phone]) await down(d.page);
    await phone.page.getByRole("button", { name: "put it on the table" }).tap();
    await both("out");
    assert.deepEqual(phone.errors, []);
  });
});

test("Music goes on by itself before a song is over: the record goes on, and the one whose Mac it is hears what to do about it", async () => {
  const other = await roomWithMusic({ PRETEND_SECS: "9", PRETEND_EARLY: "4", PRETEND_TICKS: "" });
  try {
    const [a, b] = await Promise.all([enter(chrome, other.links.a, { prepare: listening }), enter(chrome, other.links.b, { prepare: listening })]);
    for (const d of [a, b]) await d.page.mouse.click(5, 5);
    await putOn(b.page, "Tiny Orchestra");
    for (const d of [a, b]) {
      await down(d.page);
      await open(d);
    }
    await until(async () => (await music(a.page)).on.n === 1, "the next song", 12_000);
    const says = (d) => d.page.locator(".records .hint", { hasText: "turn off Song Transitions in Music's settings, under Playback" });
    await says(a).waitFor();
    assert.equal(await says(b).count(), 0, "Ben can do nothing about it");
    await a.page.screenshot({ path: join(shots, "records-blends.png") });
    const at = (await music(a.page)).on.began + 2000;
    await wait(at + 1500 - Date.now());
    assert.ok((await loudness(b.page, at + 300, at + 1300)).rms > 0.005, "the next one is heard");
    for (const d of [a, b]) assert.deepEqual(d.errors, []);
    for (const d of [a, b]) await d.context.close();
  } finally {
    await other.server.stop({ wipe: true });
  }
});

test("the owner lets the other one hear what Music is playing already, and nobody is shown a button that does nothing", async () => {
  const other = await roomWithMusic({ PRETEND_PLAYS: "1", PRETEND_TICKS: "" });
  try {
    const [a, b] = await Promise.all([enter(chrome, other.links.a, { prepare: listening }), enter(chrome, other.links.b, { prepare: listening })]);
    for (const d of [a, b]) await open(d);
    const front = a.page.locator('.standing [data-sleeve^="n"]');
    await front.waitFor();
    assert.equal(await b.page.locator('.standing [data-sleeve^="n"]').count(), 0, "that is hers alone");
    await b.page.locator(".crate .standing button").nth(1).click();
    await b.page.getByRole("button", { name: "put it on", exact: true }).click();
    await b.page.locator(".warn").getByText("Ana is listening to something in Music, so it is left alone.").waitFor();
    await b.page.getByRole("button", { name: "back to the crate" }).click();
    await front.click();
    await a.page.getByRole("button", { name: "let Ben hear it too" }).click();
    for (const d of [a, b]) await down(d.page);
    await a.page.getByRole("button", { name: "lift the needle" }).waitFor();
    await b.page.locator(".warn").waitFor({ state: "detached" });
    const strip = b.page.locator(".on-now");
    assert.deepEqual(await strip.locator(".on-now-do button").evaluateAll((l) => l.map((x) => x.getAttribute("aria-label"))), ["the song before", "pause", "next song"]);
    await strip.locator("img.seen").waitFor();
    await strip.getByRole("button", { name: /^look at/ }).click();
    await b.page.locator(".pulled .solid", { hasText: "lift the needle" }).waitFor();
    assert.equal(await b.page.getByText("It is not there any more.").count(), 0);
    await wait(2600);
    assert.ok((await loudness(b.page, Date.now() - 800)).rms > 0.005, "he hears it");
    await b.page.locator(".pulled .solid").click();
    await until(async () => (await needle(a.page)) === "up", "he may stop it too");
    await b.page.locator(".pulled .solid", { hasText: "lower the needle" }).click();
    for (const d of [a, b]) await down(d.page);
    await b.page.getByRole("button", { name: "back to the crate" }).click();
    assert.match(await b.page.evaluate(() => document.activeElement.getAttribute("aria-label")), /^look at/, "back at the strip, where he came from");
    for (const d of [a, b]) assert.deepEqual(d.errors, []);
    for (const d of [a, b]) await d.context.close();
  } finally {
    await other.server.stop({ wipe: true });
  }
});

test("a large library: going on looking brings more of them, until there are none", async () => {
  const other = await roomWithMusic({ PRETEND_MANY: "200", PRETEND_TICKS: "" });
  try {
    const d = await enter(chrome, other.links.a, { prepare: listening });
    await open(d);
    const panel = d.page.locator(".panel");
    let pages = 0;
    d.page.on("request", (r) => (pages += /music\/crate/.test(r.url())));
    const toTheEnd = () =>
      until(async () => {
        await panel.evaluate((e) => e.scrollTo(0, e.scrollHeight));
        return !(await d.page.locator(".further").count());
      }, "all of them", 15_000);
    assert.equal((await names(d.page)).length, 60);
    await toTheEnd();
    const all = await names(d.page);
    assert.ok(all.length > 220, `${all.length} records`);
    assert.equal(pages, Math.ceil(all.length / 60) - 1, "each handful is asked for once");
    assert.equal(new Set(all).size, all.length, "none of them twice");
    assert.match(all.at(-1), /From the Attic, 200/);
    // and again, for whoever has looked at another shelf in between
    await panel.evaluate((e) => e.scrollTo(0, 0));
    await d.page.getByRole("button", { name: "playlists" }).click();
    await until(async () => (await d.page.locator('.standing [data-sleeve^="p"]').count()) > 0, "playlists");
    assert.equal(await d.page.locator(".further").count(), 0);
    await d.page.getByRole("button", { name: "lately" }).click();
    await until(async () => (await names(d.page))[0] === all[0], "lately again");
    assert.equal((await names(d.page)).length, 60, "it begins at the front");
    await toTheEnd();
    assert.deepEqual(await names(d.page), all);
    // one that stands far back is put back where it was
    const far = d.page.locator(".crate .standing button").nth(170);
    await far.click();
    await d.page.getByRole("button", { name: "back to the crate" }).click();
    assert.equal(await d.page.evaluate(() => document.activeElement.getAttribute("aria-label")), all[170]);
    assert.ok(await d.page.evaluate(() => { const r = document.activeElement.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }), "and in sight");
    // what was found by looking for it goes on in the same way
    // (with the keys: whoever is quicker than the answer is at the first of them, and the end of the crate hands on to the
    // last one that stood there before the rest came)
    const at = () => d.page.evaluate(() => document.activeElement.getAttribute("aria-label"));
    await d.page.locator(".crate-find input").focus();
    await d.page.keyboard.type("attic");
    await d.page.keyboard.press("Tab");
    await until(async () => (await names(d.page)).every((n) => /Attic/.test(n)), "only those");
    assert.equal(await at(), (await names(d.page))[0]);
    await d.page.locator(".further").evaluate((b) => b.focus({ preventScroll: true }));
    await toTheEnd();
    const found = await names(d.page);
    assert.equal(await at(), found[(Math.ceil(found.length / 60) - 1) * 60 - 1]);
    assert.equal((await names(d.page)).filter((n) => /^From the Attic/.test(n)).length, 200);
    assert.deepEqual(d.errors, []);
    await d.context.close();
  } finally {
    await other.server.stop({ wipe: true });
  }
});

test("what its owner is asked about is always what Music is playing just then", async () => {
  const other = await roomWithMusic({ PRETEND_PLAYS: "1", PRETEND_TICKS: "", PRETEND_SECS: "7", PRETEND_GOES_ON: "1" });
  try {
    const [a, b] = await Promise.all([enter(chrome, other.links.a, { prepare: listening }), enter(chrome, other.links.b, { prepare: listening })]);
    await open(a);
    await a.page.locator('.standing [data-sleeve^="n"]').click();
    const title = a.page.locator(".pulled h2");
    const first = await title.textContent();
    assert.notEqual(first, "Something Nobody Asked For");
    const share = a.page.getByRole("button", { name: "let Ben hear it too" });
    await share.focus();
    const at = await share.boundingBox();
    await a.page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    await a.page.mouse.down(); // (they mean the song that they see)
    await until(async () => (await title.textContent()) === "Something Nobody Asked For", "Music has gone on, and so has the sleeve", 12_000);
    await a.page.mouse.up();
    await a.page.keyboard.press("Enter");
    await wait(600);
    assert.equal((await music(b.page)).on, null, "what they had not seen when they pressed is not shared");
    assert.equal(await a.page.evaluate(() => document.activeElement.textContent), "let Ben hear it too", "and whoever is at the button stays at it");
    // put back, it is the song of now that stands at the front
    await a.page.getByRole("button", { name: "back to the crate" }).click();
    await a.page.locator('.standing [aria-label="Something Nobody Asked For"]').click();
    await share.click();
    for (const d of [a, b]) await down(d.page);
    assert.equal((await music(b.page)).on.song.name, "Something Nobody Asked For");
    // the room hears it now, so it is not in the crate any more: whoever goes back there with the keys is still in the panel
    await a.page.getByRole("button", { name: "back to the crate" }).focus();
    await a.page.keyboard.press("Enter");
    await until(async () => !(await a.page.locator('.standing [data-sleeve^="n"]').count()), "it is not in the crate");
    assert.equal(await a.page.evaluate(() => document.activeElement.getAttribute("aria-label")), "look at Something Nobody Asked For");
    for (const d of [a, b]) assert.deepEqual(d.errors, []);
    for (const d of [a, b]) await d.context.close();
  } finally {
    await other.server.stop({ wipe: true });
  }
});

test("for somebody who wants things to stand still, they do; in Safari's engine too", async () => {
  const kit = await deafWebkit();
  const other = await roomWithMusic({ PRETEND_TICKS: "" });
  try {
    const still = async (c) => (await listening(c), await c.addInitScript(() => {}));
    const d = await enter(kit, other.links.a, { prepare: still });
    await d.page.emulateMedia({ reducedMotion: "reduce" });
    await d.page.mouse.click(5, 5);
    await open(d);
    await putOn(d.page, "Marigold");
    await down(d.page);
    await wait(600);
    const moving = await d.page.evaluate(() => document.getAnimations().filter((x) => x.playState === "running" && x.effect?.target?.closest?.(".records")).map((x) => x.animationName ?? x.transitionProperty));
    assert.deepEqual(moving, []);
    const { deck } = await music(d.page);
    assert.equal(deck.turning, false);
    assert.equal(deck.angle, 0);
    assert.ok(deck.arm >= 0 && deck.arm < 0.1, "the arm is on the record all the same");
    assert.match(deck.says, /^Marigold, Lou Castellane$/);
    assert.deepEqual(d.errors, []);
  } finally {
    await kit.close();
    await other.server.stop({ wipe: true });
  }
});

describe("a song that is not in the library", () => {
  let a, b;
  before(async () => {
    [a, b] = await Promise.all([enter(chrome, room.links.a, { prepare: listening }), enter(chrome, room.links.b, { prepare: listening, viewport: { width: 390, height: 780 }, touch: true })]);
    for (const d of [a, b]) d.page.setDefaultTimeout(8000);
    await a.page.mouse.click(5, 5);
  });
  after(async () => {
    room.apple.down = false;
    for (const d of [a, b]) await d?.context.close();
  });
  const far = (d) => d.page.locator(".far");
  const inFar = (d) => far(d).locator(".standing button").evaluateAll((l) => l.map((x) => x.getAttribute("aria-label")));

  test("comes after what is in the crate, once, and Apple is asked for no more than what somebody stopped at", async () => {
    await open(a);
    const before = room.apple.asked.length;
    await a.page.locator(".crate-find input").pressSequentially("harbour", { delay: 60 });
    await far(a).getByRole("button", { name: "Far Harbour, Isla Trent" }).locator("img.seen").waitFor();
    // (the one in the library is above, and Apple's copy of it is not shown again)
    assert.ok((await a.page.locator(".records > .crate .standing button").evaluateAll((l) => l.map((x) => x.getAttribute("aria-label")))).includes("Harbour Song, the song, The Tin Lanterns"));
    assert.deepEqual(await inFar(a), ["Far Harbour, Isla Trent"]);
    assert.equal(room.apple.asked.length - before, 1, room.apple.asked.slice(before).join(" "));
    await a.page.screenshot({ path: join(shots, "far-crate.png") });
  });

  test("is put on from a phone, and both of them hear that song and nothing before it", async () => {
    await open(b);
    await b.page.locator(".crate-find input").fill("breakwater");
    await far(b).getByRole("button", { name: "Breakwater, the song, Isla Trent" }).tap();
    assert.equal(await b.page.getByRole("link", { name: "look at it in Apple Music" }).getAttribute("href"), "https://music.apple.com/fr/album/x/9001?i=900102");
    await b.page.screenshot({ path: join(shots, "far-phone.png") });
    const since = Date.now();
    await b.page.getByRole("button", { name: "put it on", exact: true }).tap();
    for (const d of [a, b]) await down(d.page);
    const { on } = await music(a.page);
    assert.deepEqual([on.song.name, on.by, on.sleeve.far], ["Breakwater", "b", true]);
    await wait(on.began + 2000 + 1500 - Date.now());
    const l = await loudness(a.page, on.began + 2300);
    assert.ok(l.rms > 0.001, `it is heard: ${l.rms}`);
    assert.ok((await loudness(a.page, since, on.began + 1700)).rms < 0.0005, "and the first song of its album is not");
  });

  test("without Apple the crate is as it was, and says so", async () => {
    room.apple.down = true;
    await a.page.locator(".crate-find input").fill("kettle");
    await a.page.getByRole("button", { name: "Kettle, the song, Marlow & Fern" }).waitFor();
    await far(a).getByText("Apple Music cannot be looked through just now.").waitFor();
    assert.deepEqual(await inFar(a), []);
  });
});

test("when Music does not follow an address any more, it is said, and the library plays on", async () => {
  const r = await roomWithMusic({ PRETEND_NO_PAGES: "1" });
  const d = await enter(chrome, r.links.a, { prepare: listening });
  try {
    await d.page.mouse.click(5, 5);
    await open(d);
    await d.page.locator(".crate-find input").fill("one match");
    await d.page.getByRole("button", { name: "One Match, the song, Theo Vance" }).click();
    await d.page.getByRole("button", { name: "put it on", exact: true }).click();
    await until(async () => (await music(d.page)).trouble === "far", "it says so", 18_000);
    await d.page.getByText("That one could not be put on from Apple Music just now.").waitFor();
    await putOn(d.page, "Paper Boats");
    await down(d.page);
    assert.equal((await music(d.page)).trouble, null);
  } finally {
    await d.context.close();
    await r.server.stop({ wipe: true });
  }
});
