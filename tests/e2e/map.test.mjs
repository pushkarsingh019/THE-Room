// One map for two people, in two real browsers. The map pictures and the place finder are answered here, so none of this
// needs the internet, and anything the map would ask of anybody else is noticed.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { enter, launch, noting, objects, setUp, shots, startServer, state, toMiddle, until, wait } from "./helpers.mjs";

let server, links, browser, a, b;
mkdirSync(shots, { recursive: true });

// ---------------------------------------------------------------- the world outside, as these tests have it

const TILES = "https://tile.openstreetmap.org";
const FINDER = "https://nominatim.openstreetmap.org";
/** Every address either browser asks for, and every question to the place finder. */
const asked = new Set();
const tiles = [];
const questions = [];
let finderIsDown = false;
let tilesAreDown = false;
let finderTakes = 60;

const PLACES = {
  lisbon: { lat: "38.7077507", lon: "-9.1365919", name: "Lisbon", display_name: "Lisbon, Portugal", boundingbox: ["38.6913994", "38.7967584", "-9.2298356", "-9.0863328"] },
  fiji: { lat: "-18.1239696", lon: "179.0122737", name: "Fiji", display_name: "Fiji", boundingbox: ["-21.9434274", "-12.2613866", "-180.0000000", "180.0000000"] },
  "10 downing street": { lat: "51.5034878", lon: "-0.1276965", name: "", display_name: "10, Downing Street, Westminster, London, England, SW1A 2AA, United Kingdom", boundingbox: ["51.5032573", "51.5036483", "-0.1278356", "-0.1273038"] },
};

const outside = async (context) => {
  noting(asked)(context);
  // nobody's whereabouts are ever asked for
  await context.addInitScript(() => {
    for (const how of ["getCurrentPosition", "watchPosition"]) Geolocation.prototype[how] = () => console.error("asked where this person is");
  });
  // nothing but the room itself is let through (its two addresses are on one machine, here and where it is deployed)
  const { hostname } = new URL(server.base);
  await context.route((url) => /^https?:$/.test(url.protocol) && url.hostname !== hostname, (route) => route.abort());
  await context.route(`${TILES}/**`, (route) => {
    const url = route.request().url();
    tiles.push({ url, from: route.request().headers().referer });
    if (tilesAreDown) return route.abort();
    const [z, x, y] = new URL(url).pathname.match(/\d+/g).map(Number);
    const body = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="hsl(${(x * 47 + y * 71 + z * 90) % 360} 32% 82%)"/><path d="M0 0h256v256" fill="none" stroke="#8a8578"/><text x="16" y="136" font-size="26" fill="#6d625b">${z} / ${x} / ${y}</text></svg>`;
    return route.fulfill({ contentType: "image/svg+xml", body });
  });
  await context.route(`${FINDER}/**`, async (route) => {
    const url = new URL(route.request().url());
    questions.push({ at: Date.now(), q: url.searchParams.get("q"), url });
    if (finderIsDown) return route.abort();
    await wait(finderTakes);
    const found = PLACES[url.searchParams.get("q").toLowerCase()];
    return route.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(found ? [found] : []) }).catch(() => {});
  });
};

// ---------------------------------------------------------------- one person at the map

async function atMap(who) {
  const { page } = who;
  const frame = await until(() => page.frames().find((f) => f.url().includes("/map/")), "the map's frame");
  await frame.waitForFunction(() => window.__map && document.querySelector(".leaflet-tile-loaded"));
  /** A place on the map (in its own dots) as a place on this person's screen. */
  const place = async () => {
    const f = await page.locator('iframe[title="Map"]').boundingBox();
    const k = f.width / (await frame.evaluate(() => innerWidth));
    return ([x, y]) => [f.x + x * k, f.y + y * k];
  };
  const drag = async (points, { lift = true, slowly = 15, settle = 0 } = {}) => {
    const at = await place();
    await page.mouse.move(...at(points[0]));
    await page.mouse.down();
    for (const p of points.slice(1)) {
      await page.mouse.move(...at(p));
      await wait(slowly);
    }
    await wait(settle);
    if (lift) await page.mouse.up();
  };
  const tap = async (p) => page.mouse.click(...(await place())(p));
  const view = () =>
    frame.evaluate(() => {
      const { lat, lng } = window.__map.getCenter();
      return { lat, lng: ((((lng + 180) % 360) + 360) % 360) - 180, zoom: window.__map.getZoom() };
    });
  const press = (label) => frame.locator(`#steps button[aria-label="${label}"]`).click();
  /** Take the pointer off the map: the name beside it covers a little of the other person's. */
  const away = () => page.mouse.move(3, 3);
  // (a pin itself has no size: it is a point, and what can be seen hangs from it)
  const pin = (text) => frame.locator(".pin", { has: frame.locator(".label", { hasText: text }) });
  return { page, frame, place, drag, tap, view, press, away, pin };
}
const path = (from, to, n = 12) => Array.from({ length: n + 1 }, (_, i) => [from[0] + ((to[0] - from[0]) * i) / n, from[1] + ((to[1] - from[1]) * i) / n]);

/** The map as this person's room has it: what is really kept. */
const kept = async (who) => (await objects(who.page)).find((o) => o.props.activity === "map").props.state;
/** Every pin's id, with where it is, who put it there and its words. */
const pins = async (who) => {
  const all = await kept(who);
  return Object.keys(all).filter((k) => k.startsWith("e:")).map((k) => [k.slice(2), { ...all[k], text: all[`u:${k.slice(2)}`] ?? "" }]);
};
const pinned = async (who, id) => Object.fromEntries(await pins(who))[id];
/** How many dots apart two views are on the screen. Infinity if one is closer than the other. */
const between = (p, q) => {
  if (Math.abs(p.zoom - q.zoom) > 0.001) return Infinity;
  const flat = ({ lat, lng }) => [lng / 360, Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI)];
  const [[x, y], [u, v]] = [flat(p), flat(q)];
  const dx = Math.abs(x - u);
  return Math.hypot(Math.min(dx, 1 - dx), y - v) * 256 * 2 ** p.zoom;
};
const WORLD = { lat: 13, lng: 10, zoom: 1 };
const isWorld = (v) => JSON.stringify(v) === JSON.stringify(WORLD);
/** Both see the same part of the map, and it is what the room has. `also` says what is being waited for. */
const together = (what, also = () => true) =>
  until(async () => {
    const [p, q, r, s] = [await ana.view(), await ben.view(), await kept(a), await kept(b)];
    const room = r.view ?? WORLD;
    return also(room) && between(p, room) < 1.5 && between(q, room) < 1.5 && isDeepStrictEqual(r, s) && room;
  }, what);
/** What this person's browser tells the room from now on. */
const telling = (page) => {
  const sent = [];
  page.on("websocket", (s) => s.on("framesent", (f) => /"t":"ops"/.test(String(f.payload)) && sent.push(String(f.payload))));
  return sent;
};

let ana, ben;
before(async () => {
  server = await startServer();
  links = await setUp(server);
  browser = await launch();
  a = await enter(browser, links.a, { prepare: outside });
  b = await enter(browser, links.b, { prepare: outside });
});
after(async () => {
  await browser?.close();
  await server?.stop({ wipe: true });
});

describe("the map", () => {
  test("comes out of the drawer for both, showing the whole world and nobody's whereabouts", async () => {
    await a.page.click(".drawer-btn");
    await a.page.click('.pull:has-text("map")');
    ana = await atMap(a);
    ben = await atMap(b);
    for (const who of [ana, ben]) {
      assert.deepEqual(await who.view(), WORLD);
      const world = await who.frame.evaluate(() => {
        const size = window.__map.getSize();
        const [w, e] = [-179, 179].map((lng) => window.__map.latLngToContainerPoint([0, lng]).x);
        return w >= 0 && e <= size.x;
      });
      assert.ok(world, "from one end of the world to the other");
    }
    await wait(600);
    assert.deepEqual(await kept(a), {}, "looking at it writes nothing down");
  });

  test("says in plain words whose pictures they are, and leads nowhere else", async () => {
    const words = ana.frame.locator("#from");
    assert.match(await words.innerText(), /The map pictures come from © OpenStreetMap contributors, openstreetmap\.org\/copyright/);
    assert.ok(await words.isVisible());
    assert.equal(await ana.frame.locator("a, iframe, form").count(), 0);
    // its rules ask for the address of the page the pictures are on; it gets that, and not a word more
    const { actOrigin } = await state(a.page);
    assert.ok(tiles.length > 0);
    for (const t of tiles) assert.equal(t.from, `${actOrigin}/`);
  });

  test("when one moves it, the other's glides along before the hand is lifted, and both come to rest in the same place", async () => {
    await ben.frame.evaluate(() => {
      window.__path = [];
      window.__map.on("move", () => window.__path.push(window.__map.latLngToContainerPoint([18, 10]).x));
    });
    await ana.drag(path([420, 200], [220, 240], 20), { lift: false, slowly: 25 });
    await until(async () => between(await ana.view(), await ben.view()) < 6, "Ben's map close behind while Ana still holds hers");
    await a.page.mouse.up();
    const v = await together("the same view for both");
    assert.ok(v.lng > 60, "and it really moved");
    const steps = await ben.frame.evaluate(() => window.__path.map((x, i, all) => (i ? all[i - 1] - x : 0)));
    assert.ok(steps.length > 15, `in many small steps: ${steps.length}`);
    assert.ok(Math.max(...steps.map(Math.abs)) < 60, `never a jump: ${Math.max(...steps)}`);
    assert.ok(Math.min(...steps) > -4, `and never back again: ${Math.min(...steps)}`);
  });

  test("it is never pulled out from under a hand, and catches up when the hand lets go", async () => {
    await ana.away();
    const before = await ana.view();
    const at = await ana.place();
    await a.page.mouse.move(...at([200, 350]));
    await a.page.mouse.down(); // Ana only holds it
    await ben.drag(path([300, 200], [420, 180]));
    await ben.away();
    await until(async () => between(await ben.view(), before) > 60 && between((await kept(a)).view, before) > 60, "Ben has moved it, and Ana's room knows");
    await wait(400);
    assert.ok(between(await ana.view(), before) < 0.1, "Ana's has not moved at all");
    await a.page.mouse.up();
    await together("Ana's map catches up");
    assert.equal((await pins(a)).length, 0, "holding it is not pinning");
  });

  test("both pull at once: each keeps their own until the last one lets go", async () => {
    const [atA, atB] = [await ana.place(), await ben.place()];
    await a.page.mouse.move(...atA([150, 380]));
    await b.page.mouse.move(...atB([500, 120]));
    await a.page.mouse.down();
    await b.page.mouse.down();
    for (let i = 1; i <= 15; i++) {
      await Promise.all([a.page.mouse.move(...atA([150 + i * 8, 380])), b.page.mouse.move(...atB([500 - i * 12, 120]))]);
      await wait(20);
    }
    await wait(250);
    const [p, q] = [await ana.view(), await ben.view()];
    assert.ok(between(p, q) > 200, "they went different ways");
    await a.page.mouse.up();
    await wait(300);
    assert.ok(between(await ben.view(), q) < 0.1, "Ana letting go does not move Ben's");
    await b.page.mouse.up();
    const end = await together("one view again");
    assert.ok(between(end, q) < 40, "it is where the last hand left it");
    await ana.away();
    await ben.away();
  });

  test("closer and further: with the wheel, the buttons and the keys", async () => {
    const at = await ana.place();
    const start = (await kept(a)).view.zoom;
    await a.page.mouse.move(...at([200, 150]));
    const spot = () => ana.frame.evaluate(() => { const p = window.__map.containerPointToLatLng([200, 150]); return [p.lat, p.lng]; });
    const was = await spot();
    for (let i = 0; i < 3; i++) {
      await a.page.mouse.wheel(0, -120);
      await wait(320);
    }
    const near = await together("both closer", (v) => v.zoom >= start + 2);
    assert.ok(Number.isInteger(near.zoom), `${near.zoom}`);
    const now = await spot();
    assert.ok(Math.abs(was[0] - now[0]) < 1.5 && Math.abs(was[1] - now[1]) < 1.5, "closer to where she was pointing");
    await ben.press("further away");
    await together("one step back for both", (v) => v.zoom === near.zoom - 1);
    await ben.press("closer");
    await ben.press("closer"); // twice, faster than the map can follow
    const far = await together("two steps closer", (v) => v.zoom === near.zoom + 1);
    await ana.away();
    await ana.frame.locator("#map").focus();
    await a.page.keyboard.press("ArrowRight");
    await together("moved with a key", (v) => between(v, far) > 20);
    await ben.press("the whole world");
    await together("the whole world again", isWorld);
  });

  test("for someone who has asked their device for less movement, it is simply there", async () => {
    await b.page.emulateMedia({ reducedMotion: "reduce" });
    await ben.frame.evaluate(() => {
      window.__moves = 0;
      window.__map.on("move", () => window.__moves++);
    });
    await ana.press("closer");
    await together("closer for both", (v) => v.zoom === 2);
    assert.ok((await ben.frame.evaluate(() => window.__moves)) <= 2, "in one go");
    await b.page.emulateMedia({ reducedMotion: null });
    await ana.press("the whole world");
    await together("the whole world again", isWorld);
  });

  test("round the world and over the line where east meets west, it takes the short way", async () => {
    for (let i = 0; i < 3; i++) await ana.press("closer");
    await together("closer", (v) => v.zoom === 4);
    // eastwards until it is on the other side
    for (let i = 0; (await ana.view()).lng > 0 && i < 12; i++) await ana.drag(path([600, 200], [60, 200], 8), { slowly: 12, settle: 80 });
    await ana.away();
    await together("the same view on the far side", (v) => v.lng < -90 && v.lng >= -180);
    // back over the line in one short pull: Ben's map does not go all the way round to get there
    await ben.frame.evaluate(() => {
      window.__lngs = [];
      window.__map.on("move", () => window.__lngs.push(window.__map.getCenter().lng));
    });
    await ana.drag(path([60, 200], [600, 200], 14), { settle: 80 });
    await ana.drag(path([60, 200], [600, 200], 14), { settle: 80 });
    await ana.away();
    await together("back again", (v) => v.lng > 90);
    const lngs = await ben.frame.evaluate(() => window.__lngs);
    assert.ok(Math.max(...lngs) - Math.min(...lngs) < 180, `the short way: from ${Math.min(...lngs)} to ${Math.max(...lngs)}`);
    await ana.press("the whole world");
    await together("the whole world", isWorld);
  });

  test("it cannot be pulled off the top of the wall", async () => {
    await ana.press("closer");
    await together("a little closer", (v) => v.zoom === 2);
    for (let i = 0; i < 4; i++) await ana.drag(path([300, 100], [300, 430], 6), { settle: 80 });
    await ana.away();
    await together("the top of the world", (v) => v.lat > 60);
    const top = await ana.frame.evaluate(() => window.__map.latLngToContainerPoint([85.0511, 0]).y);
    assert.ok(top <= 1, `no bare wall above it: ${top}`);
    await ana.press("the whole world");
    await together("back", isWorld);
  });
});

describe("pins", () => {
  test("a tap puts one down in your colour, and the words appear for the other as they are written", async () => {
    await ana.tap([300, 200]);
    const [[id, fresh]] = await until(async () => (await pins(b)).length === 1 && pins(b), "Ana's pin in Ben's room");
    assert.deepEqual(Object.keys(fresh).sort(), ["by", "lat", "lng", "text"], "where, what and who; not when");
    assert.equal(fresh.by, "a");
    await a.page.keyboard.type("the pink ", { delay: 30 });
    await until(async () => (await ben.frame.locator(".label:visible").innerText()).startsWith("the pink"), "the first words, before she has finished");
    await a.page.keyboard.type("house", { delay: 30 });
    await a.page.keyboard.press("Enter");
    await until(async () => (await pinned(b, id)).text === "the pink house", "all of it");
    await ana.away();
    // the point of the pin is on the very place she tapped, for both of them
    for (const who of [ana, ben]) {
      const tip = await who.pin("the pink house").evaluate((e) => e.getBoundingClientRect().toJSON());
      assert.ok(Math.hypot(tip.x - 300, tip.y - 200) < 1.5, `${tip.x}, ${tip.y}`);
    }
    await ben.tap([420, 300]);
    await b.page.keyboard.type("lunch?");
    await b.page.keyboard.press("Enter");
    await ben.away();
    await until(() => ana.pin("lunch?").locator(".label").isVisible(), "Ben's on Ana's map");
    const { people } = await state(a.page);
    const colour = (who, text) => who.pin(text).evaluate((e) => e.style.getPropertyValue("--whose"));
    for (const who of [ana, ben]) {
      assert.equal(await colour(who, "the pink house"), people.a.color);
      assert.equal(await colour(who, "lunch?"), people.b.color);
    }
    assert.equal(await ben.pin("the pink house").getAttribute("aria-label"), "Ana's pin: the pink house");
    assert.match(await ben.pin("lunch?").locator(".label").evaluate((e) => getComputedStyle(e).fontFamily), /Caveat/);
    await wait(300);
    await a.page.screenshot({ path: join(shots, "map-pins.png") });
  });

  test("both pin at the same moment, and nothing is lost", async () => {
    const before = (await pins(a)).length;
    await Promise.all([ana.tap([120, 330]), ben.tap([520, 120])]);
    await Promise.all([a.page.keyboard.type("hers"), b.page.keyboard.type("his")]);
    await Promise.all([a.page.keyboard.press("Enter"), b.page.keyboard.press("Enter")]);
    await until(async () => (await pins(a)).length === before + 2 && isDeepStrictEqual(await kept(a), await kept(b)), "both pins for both");
    assert.deepEqual((await pins(a)).map(([, p]) => p.text).sort(), ["hers", "his", "lunch?", "the pink house"]);
  });

  test("a tap that only finishes the writing, or a second quick one, puts no other pin down", async () => {
    const n = (await pins(a)).length;
    await a.page.mouse.dblclick(...(await ana.place())([560, 380]));
    await until(async () => (await pins(a)).length === n + 1, "one for a double tap");
    assert.equal(await ana.frame.locator(".card").count(), 1, "ready to be written on");
    await wait(450);
    await ana.tap([60, 250]);
    await wait(300);
    assert.equal((await pins(a)).length, n + 1);
    assert.equal(await ana.frame.locator(".card").count(), 0, "the writing is finished");
  });

  test("dragging one moves it for the other too, and does not move the map", async () => {
    await ana.away();
    const before = await ana.view();
    const at = await ana.place();
    const head = await ana.pin("lunch?").locator(".head").boundingBox();
    const x = head.x + head.width / 2;
    const y = head.y + head.height / 2;
    const k = at([1, 0])[0] - at([0, 0])[0];
    await a.page.mouse.move(x, y);
    await a.page.mouse.down();
    for (let i = 1; i <= 12; i++) {
      await a.page.mouse.move(x - i * 10 * k, y - i * 5 * k);
      await wait(20);
    }
    const spot = () => ben.pin("lunch?").evaluate((e) => e.getBoundingClientRect().toJSON());
    await until(async () => Math.hypot((await spot()).x - 300, (await spot()).y - 240) < 3, "Ben sees it move while she still holds it");
    await a.page.mouse.up();
    await ana.away();
    await wait(300);
    assert.ok(between(await ana.view(), before) < 0.1);
    const lunch = (await pins(b)).find(([, p]) => p.text === "lunch?")[1];
    assert.equal(lunch.by, "b", "it is still Ben's, whoever moves it");
  });

  test("writing on a label is not disturbed when the other moves the map, and goes on where it was", async () => {
    await ana.pin("hers").locator(".head").click();
    const input = ana.frame.locator(".card input");
    assert.equal(await input.inputValue(), "hers");
    const was = await ana.view();
    await a.page.keyboard.press("End");
    await a.page.keyboard.type(", the");
    await ben.drag(path([300, 380], [200, 330]));
    await ben.away();
    await until(async () => between((await kept(a)).view, was) > 60, "Ben moved the map");
    await a.page.keyboard.type(" little beach");
    assert.equal(await input.inputValue(), "hers, the little beach");
    assert.ok(between(await ana.view(), was) < 0.1, "it stayed still under her words");
    await a.page.keyboard.press("Enter");
    await together("then hers catches up");
    assert.ok((await pins(b)).some(([, p]) => p.text === "hers, the little beach"));
  });

  test("one moves a pin while the other, out of signal, writes on it: it has moved, and has every word", async () => {
    const [id, was] = (await pins(a)).find(([, p]) => p.text === "his");
    await b.context.setOffline(true);
    await ben.pin("his").locator(".head").click();
    await b.page.keyboard.press("End");
    await b.page.keyboard.type(" favourite beach");
    await b.page.keyboard.press("Enter");
    const head = await ana.pin("his").locator(".head").boundingBox();
    await a.page.mouse.move(head.x + head.width / 2, head.y + head.height / 2);
    await a.page.mouse.down();
    for (let i = 1; i <= 8; i++) await a.page.mouse.move(head.x + head.width / 2 - i * 6, head.y + head.height / 2 + i * 5);
    await a.page.mouse.up();
    await wait(300);
    const moved = await pinned(a, id);
    assert.notEqual(moved.lng, was.lng);
    await b.context.setOffline(false);
    for (const who of [a, b]) await until(async () => isDeepStrictEqual(await pinned(who, id), { ...moved, text: "his favourite beach" }), "both changes, for both", 15000);
    await wait(600); // until it has glided there
    await ben.pin("his").locator(".head").click();
    await b.page.keyboard.press(process.platform === "darwin" ? "Meta+a" : "Control+a");
    await b.page.keyboard.type("his");
    await b.page.keyboard.press("Enter");
    for (const who of [ana, ben]) await who.away();
    await together("and as it was");
  });

  test("a label being written on stays open however busy the other is", async () => {
    // Ben's side sends something every few thousandths of a second, so his news and her taps keep crossing on the way
    await ben.frame.evaluate(() => {
      let i = 0;
      window.busy = setInterval(() => window.parent.postMessage({ t: "patch", patch: { "e:busy": { lat: 60, lng: 100 + (i++ % 9), by: "b" } } }, "*"), 12);
    });
    const n = (await pins(a)).length;
    for (let i = 0; i < 8; i++) {
      await ana.tap([40 + i * 60, 415]);
      await a.page.keyboard.type(`no ${i}`, { delay: 12 });
      await a.page.keyboard.press("Enter");
      await wait(420);
    }
    await ben.frame.evaluate(() => clearInterval(window.busy));
    await until(async () => (await pins(b)).length >= n + 8, "all of them");
    const words = (await pins(b)).map(([, p]) => p.text);
    for (let i = 0; i < 8; i++) assert.ok(words.includes(`no ${i}`), `"no ${i}" is among: ${words}`);
    const all = (await pins(b)).filter(([id, p]) => id === "busy" || /^no \d$/.test(p.text)).map(([id]) => id);
    await ben.frame.evaluate((all) => window.parent.postMessage({ t: "patch", patch: Object.fromEntries(all.flatMap((id) => [[`e:${id}`, null], [`u:${id}`, null]])) }, "*"), all);
    await ana.away();
    await together("tidied up", async () => true);
  });

  test("taking one away leaves nothing behind, and it can be put back", async () => {
    const [id, his] = (await pins(a)).find(([, p]) => p.text === "his");
    await ana.pin("his").locator(".head").click();
    assert.equal(await ana.frame.locator(".card").count(), 1);
    await wait(450);
    await ana.pin("his").locator(".head").click();
    assert.equal(await ana.frame.locator(".card").count(), 0, "a tap on the same pin finishes it");
    await ana.pin("his").locator(".head").click();
    assert.match(await ana.frame.locator(".card").innerText(), /Ben put this here/);
    await wait(150);
    await a.page.screenshot({ path: join(shots, "map-card.png") });
    await ana.frame.locator(".card button").click();
    await until(async () => !Object.keys(await kept(b)).some((k) => k.includes(id)), "nothing of it is left in the room");
    await until(async () => (await ben.pin("his").count()) === 0, "and it is gone from Ben's map");
    await ana.frame.locator('#said button:has-text("put it back")').click();
    await until(async () => isDeepStrictEqual(await pinned(b, id), his), "just as it was");
    await until(() => ben.pin("his").locator(".label").isVisible(), "on Ben's map too");
  });

  test("one that is taken away while the other is writing on it stays away", async () => {
    await ben.pin("his").locator(".head").click();
    await b.page.keyboard.type("!");
    const [id] = (await pins(a)).find(([, p]) => /^(his|!)/.test(p.text));
    await ana.frame.evaluate((id) => window.parent.postMessage({ t: "patch", patch: { [`e:${id}`]: null, [`u:${id}`]: null } }, "*"), id);
    await until(async () => !(await pinned(b, id)), "gone from the room");
    await until(async () => (await ben.frame.locator(".card").count()) === 0, "and from under his hands");
    await b.page.keyboard.type("more");
    await wait(300);
    assert.ok(!Object.keys(await kept(a)).some((k) => k.includes(id)), "and nothing of it comes back");
    await ben.away();
    await together("Ben's map is free again");
  });

  test("several taken away at once while the other, out of signal, writes on them: all of it goes, and nothing is left behind", async () => {
    const mine = [];
    for (const [x, w] of [[60, "first"], [250, "second"], [440, "third"]]) {
      await ben.tap([x, 415]);
      await b.page.keyboard.type(w);
      await b.page.keyboard.press("Enter");
      mine.push(await until(async () => (await pins(a)).find(([, p]) => p.text === w)?.[0], w));
      await wait(420);
    }
    await a.context.setOffline(true);
    await ana.pin("third").locator(".head").click();
    await a.page.keyboard.type("?");
    await a.page.keyboard.press("Enter"); // finished with this one…
    await wait(420);
    await ana.pin("first").locator(".head").click();
    await a.page.keyboard.type("!"); // …and still writing on that one
    await ben.frame.evaluate((ids) => window.parent.postMessage({ t: "patch", patch: Object.fromEntries(ids.flatMap((id) => [[`e:${id}`, null], [`u:${id}`, null]])) }, "*"), mine);
    await until(async () => !(await pins(b)).some(([id]) => mine.includes(id)), "gone on Ben's side");
    await a.context.setOffline(false);
    for (const who of [a, b]) await until(async () => !Object.keys(await kept(who)).some((k) => mine.includes(k.slice(2))), "all of it gone for both", 15000);
    await until(async () => (await ana.frame.locator(".pin").count()) === (await pins(a)).length, "and from Ana's map");
    assert.equal(await ana.frame.locator(".card").count(), 0);
    for (const who of [ana, ben]) await who.away();
    await together("one map again");
  });

  test("all the pins can be found again from anywhere", async () => {
    for (let i = 0; i < 4; i++) await ana.press("closer");
    const close = await together("somewhere close by", (v) => v.zoom === 5);
    await ana.press("all the pins");
    await together("all of them in view", (v) => v.zoom < close.zoom);
    for (const [, p] of await pins(a)) {
      const { x, y } = await ben.frame.evaluate(([lat, lng]) => { const m = window.__map; const c = m.getCenter().lng; return m.latLngToContainerPoint([lat, lng + 360 * Math.round((c - lng) / 360)]); }, [p.lat, p.lng]);
      assert.ok(x > 0 && x < 640 && y > 0 && y < 440, `“${p.text}” at ${Math.round(x)}, ${Math.round(y)}`);
    }
  });

  test("words are only words", async () => {
    await ana.press("the whole world");
    await together("the whole world", isWorld);
    await ana.tap([400, 100]);
    await a.page.keyboard.type("<img src=x onerror=alert(1)>");
    await a.page.keyboard.press("Enter");
    await until(async () => (await ben.pin("<img src=x").count()) === 1, "written out as it was written");
    assert.equal(await ben.frame.locator(".pin img").count(), 0);
  });
});

describe("going to a place by its name", () => {
  const type = async (who, words) => {
    await who.frame.locator("#where").fill("");
    await who.frame.locator("#where").pressSequentially(words, { delay: 15 });
  };
  const says = (who) => who.frame.locator("#said").innerText();

  test("nothing is asked while writing, only on pressing return; and the map goes there for both", async () => {
    await type(ana, "Lisbon");
    await wait(700);
    assert.equal(questions.length, 0, "not a letter has left the room");
    await a.page.keyboard.press("Enter");
    const v = await together("both in Lisbon", (w) => w.zoom > 8);
    assert.ok(Math.abs(v.lat - 38.74) < 0.1 && Math.abs(v.lng + 9.16) < 0.1, JSON.stringify(v));
    assert.equal(questions.length, 1);
    assert.deepEqual([...questions[0].url.searchParams.keys()], ["q", "format", "limit", "accept-language"], "the name, and nothing about who asks");
    assert.match(await says(ana), /Lisbon, Portugal/);
    assert.equal(await ben.frame.locator("#said").isVisible(), false);
    await wait(200);
    await a.page.screenshot({ path: join(shots, "map-found.png") });
    // and a pin there, if she wants one
    const n = (await pins(a)).length;
    await ana.frame.locator('#said button:has-text("put a pin there")').click();
    const lisbon = await until(async () => (await pins(b)).find(([, p]) => p.text === "Lisbon"), "a pin with its name on it");
    assert.deepEqual(lisbon[1], { lat: 38.7077507, lng: -9.1365919, text: "Lisbon", by: "a" });
    assert.equal((await pins(a)).length, n + 1);
  });

  test("one question at a time, at most one a second, and never the same one twice", async () => {
    questions.length = 0;
    finderTakes = 300;
    await type(ana, "Fiji");
    await a.page.keyboard.press("Enter");
    await type(ana, "nowhere at all");
    await a.page.keyboard.press("Enter");
    await type(ana, "10 Downing Street");
    await a.page.keyboard.press("Enter");
    await until(async () => /10 Downing Street/.test(await says(ana)), "the last one she asked for", 9000);
    await together("both there, right up close", (v) => v.zoom >= 16);
    assert.ok(questions.length >= 2 && questions.length <= 3, `${questions.length}`);
    for (let i = 1; i < questions.length; i++) assert.ok(questions[i].at - questions[i - 1].at >= 1000, `${questions[i].at - questions[i - 1].at}ms apart`);
    const n = questions.length;
    await type(ana, "Lisbon");
    await a.page.keyboard.press("Enter");
    await until(async () => /Lisbon, Portugal/.test(await says(ana)), "already known");
    assert.equal(questions.length, n);
    finderTakes = 60;
  });

  test("a country on both sides of the line where east meets west is not the whole world", async () => {
    await type(ben, "Fiji");
    await b.page.keyboard.press("Enter");
    const v = await together("both in Fiji", (w) => Math.abs(w.lng) > 170);
    assert.ok(v.zoom >= 5, `${v.zoom}`);
  });

  test("plain words when nothing is found, and when it cannot be reached", async () => {
    const before = (await kept(a)).view;
    await type(ana, "Atlantis");
    await a.page.keyboard.press("Enter");
    await until(async () => (await says(ana)) === "Nothing found for “Atlantis”.", "nothing found");
    finderIsDown = true;
    await type(ana, "Porto");
    await a.page.keyboard.press("Enter");
    await until(async () => (await says(ana)) === "The place finder can't be reached just now.", "not reached");
    finderIsDown = false;
    assert.deepEqual((await kept(a)).view, before, "the map stays where it was");
    const n = questions.length;
    await wait(1500);
    assert.equal(questions.length, n, "and it does not keep trying");
  });
});

describe("coming back to it", () => {
  test("it is as they left it, and looking changes nothing", async () => {
    await together("at rest");
    const before = JSON.stringify(await kept(a));
    const sent = telling(b.page);
    const mine = telling(a.page);
    await b.page.reload();
    await b.page.waitForFunction(() => window.__room?.().phase === "in");
    ben = await atMap(b);
    await together("the same view");
    assert.equal(await ben.pin("Lisbon").count(), 1);
    await wait(900);
    assert.equal(JSON.stringify(await kept(b)), before);
    assert.deepEqual([...sent, ...mine], [], "nothing was sent just by opening it");
  });

  test("when the pictures can't be fetched it says so, and it is still the same map", async () => {
    tilesAreDown = true;
    await ana.press("the whole world");
    await together("the whole world", isWorld);
    await ana.press("closer");
    await ana.press("closer");
    await together("closer", (v) => v.zoom === 3);
    await until(() => ben.frame.locator("#missing").isVisible(), "a word about it");
    tilesAreDown = false;
    await ana.press("closer");
    await until(async () => !(await ben.frame.locator("#missing").isVisible()), "and it goes away again");
  });

  test("the only others it ever talks to are the two it names", async () => {
    const ours = [server.base, (await state(a.page)).actOrigin].map((u) => new URL(u).host);
    const hosts = [...new Set([...asked].map((u) => new URL(u)).filter((u) => /^(https?|wss?):$/.test(u.protocol)).map((u) => u.host))].sort();
    assert.deepEqual(hosts, [...ours, new URL(TILES).host, new URL(FINDER).host].sort());
  });

  test("no errors along the way", () => {
    // (the pictures and the answer that were kept from it above, and the times the line was down)
    const real = (list) => list.filter((e) => !/Failed to load resource: net::ERR_FAILED|ERR_INTERNET_DISCONNECTED/.test(e));
    assert.deepEqual(real(a.errors), []);
    assert.deepEqual(real(b.errors), []);
  });
});

describe("on a phone", () => {
  test("a finger moves it, two fingers bring it closer, a tap puts a pin down", async () => {
    await ana.press("the whole world");
    await together("the whole world", isWorld);
    const phone = await enter(browser, links.b, { viewport: { width: 390, height: 780 }, touch: true, prepare: outside });
    const cdp = await phone.context.newCDPSession(phone.page);
    const fingers = (type, pts) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i })) });
    const his = await atMap(phone);
    await wait(900); // the room is still coming in
    // closer, with two fingers on the wall above it (lower than where the room may say "tap to hear Ana"). The phone
    // opens looking at her window and the map together, so the map is brought to the middle first.
    const now = await toMiddle(phone.page, cdp, 'iframe[title="Map"]');
    const apart = (60 * 386) / now.width - 60;
    await fingers("touchStart", [[135, 140], [255, 140]]);
    for (let i = 1; i <= 8; i++) await fingers("touchMove", [[135 - (i * apart) / 8, 140], [255 + (i * apart) / 8, 140]]);
    await fingers("touchEnd", []);
    await wait(300);
    const f = await phone.page.locator('iframe[title="Map"]').boundingBox();
    assert.ok(f.x >= -1 && f.x + f.width <= 391, `the map fits across the phone: ${Math.round(f.x)} to ${Math.round(f.x + f.width)}`);
    for (const what of ["closer", "further away", "the whole world"]) {
      const k = f.width / (await his.frame.evaluate(() => innerWidth));
      const [width, height] = await his.frame.locator(`#steps button[aria-label="${what}"]`).evaluate((e, k) => [e.offsetWidth * k, e.offsetHeight * k], k);
      assert.ok(width >= 28 && height >= 27, `${what} is big enough for a finger: ${Math.round(width)} by ${Math.round(height)}`);
    }

    const n = (await pins(a)).length;
    const at = await his.place();
    await fingers("touchStart", [at([420, 260])]);
    for (const p of path([420, 260], [240, 240], 14)) {
      await fingers("touchMove", [at(p)]);
      await wait(15);
    }
    await wait(80);
    await fingers("touchEnd", []);
    await until(async () => (await kept(a)).view.lng > 60, "moved by the finger");
    const near = async (what) => until(async () => between(await ana.view(), await his.view()) < 1.5 && between(await ana.view(), (await kept(a)).view) < 1.5 && (await kept(a)).view, what);
    const moved = await near("the same on the laptop");

    await fingers("touchStart", [at([300, 220])]);
    await fingers("touchStart", [at([300, 220]), at([340, 240])]);
    for (let i = 1; i <= 12; i++) {
      await fingers("touchMove", [at([300 - i * 9, 220 - i * 5]), at([340 + i * 9, 240 + i * 5])]);
      await wait(16);
    }
    await fingers("touchEnd", []);
    await until(async () => (await kept(a)).view.zoom >= moved.zoom + 2, "closer, by two fingers");
    const close = await near("and the same on the laptop");
    assert.ok(Number.isInteger(close.zoom), "at a whole step, where it is sharp");
    assert.equal((await pins(a)).length, n, "none of that left a pin");

    // (twice, as impatient fingers do: it is still one pin)
    await phone.page.touchscreen.tap(...at([330, 250]));
    await phone.page.touchscreen.tap(...at([334, 252]));
    await until(async () => (await pins(a)).length === n + 1, "a pin");
    const whole = await his.frame.evaluate(() => {
      const [card, buttons, from] = [".card", "#steps", "#from"].map((s) => document.querySelector(s).getBoundingClientRect());
      const under = card.right > buttons.left && card.bottom > buttons.top;
      return card.left >= 0 && card.top >= 0 && card.right <= innerWidth && card.bottom <= from.top && !under;
    });
    assert.ok(whole, "all of its card can be seen");
    await phone.page.keyboard.type("here");
    await wait(250);
    assert.equal((await pins(a)).length, n + 1);
    await phone.page.screenshot({ path: join(shots, "map-phone.png") });
    await phone.page.keyboard.press("Enter");
    await until(() => ana.pin("here").locator(".label").isVisible(), "with its word, on the laptop");
    assert.deepEqual(phone.errors.filter((e) => !/Failed to load resource/.test(e)), []);
    await phone.context.close();
  });
});

describe("in Safari's engine", () => {
  test("the same map: moved, pinned and written on", async () => {
    const safari = await launch("webkit");
    try {
      const c = await enter(safari, links.b, { prepare: outside });
      const his = await atMap(c);
      await ana.press("the whole world");
      await until(async () => (await his.view()).zoom === 1, "the whole world there too");
      await his.drag(path([400, 380], [250, 360]), { settle: 80 });
      const v = await until(async () => {
        const [p, q] = [await his.view(), await ana.view()];
        return between(p, q) < 1.5 && p.lng > 50 && p;
      }, "Ana's follows");
      await ana.press("closer");
      await until(async () => between(await his.view(), await ana.view()) < 1.5 && (await his.view()).zoom === v.zoom + 1, "and his follows hers");
      await his.tap([330, 400]);
      await c.page.keyboard.type("from Safari");
      await until(() => ana.pin("from Safari").locator(".label").isVisible(), "his words");
      await his.frame.locator('.card button:has-text("take away")').click();
      await until(async () => (await ana.pin("from Safari").count()) === 0, "taken away again");
      await c.page.screenshot({ path: join(shots, "map-safari.png") });
      assert.deepEqual(c.errors.filter((e) => !/Failed to load resource/.test(e)), []);
    } finally {
      await safari.close();
    }
  });
});
