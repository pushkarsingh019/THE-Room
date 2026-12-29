// The room as an app of its own: whether browsers will install it, where it starts, and how the page behaves once it
// is one. And the screen, which must not go to sleep in the middle of a call.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { chromium } from "playwright";
import { enter, launch, objects, setUp, shots, startServer, state, wait } from "./helpers.mjs";

let server, links, chrome, safari;
mkdirSync(shots, { recursive: true });

const until = async (fn, what, ms = 8000) => {
  const start = Date.now();
  let last;
  while (Date.now() - start < ms) {
    try {
      last = await fn();
      if (last) return last;
    } catch (e) {
      last = String(e);
    }
    await wait(60);
  }
  assert.fail(`waited ${ms}ms for: ${what} (last: ${JSON.stringify(last)})`);
};
const keyOf = (link) => new URL(link).searchParams.get("k");
const manifestAsSeenBy = (page) => page.evaluate(async () => (await fetch("/app.webmanifest")).json());

before(async () => {
  server = await startServer();
  links = await setUp(server);
  chrome = await launch();
  safari = await launch("webkit");
});
after(async () => {
  await chrome?.close();
  await safari?.close();
  await server?.stop({ wipe: true });
});

describe("installing it", () => {
  test("Chrome reads the manifest without a complaint, is willing to install the room, and is not given the key", async () => {
    // a real profile, because a private window never installs anything
    const profile = mkdtempSync(join(tmpdir(), "room-profile-"));
    const context = await chromium.launchPersistentContext(profile, { channel: "chrome", headless: true });
    try {
      const page = context.pages()[0] ?? (await context.newPage());
      await page.goto(links.a);
      await page.waitForFunction(() => window.__room?.().phase === "in");
      const cdp = await context.newCDPSession(page);
      const got = await cdp.send("Page.getAppManifest");
      assert.equal(new URL(got.url).pathname, "/app.webmanifest");
      assert.deepEqual(got.errors, []);
      const manifest = JSON.parse(got.data);
      assert.equal(manifest.start_url, "/");
      assert.ok(!got.data.includes(keyOf(links.a)));
      const { installabilityErrors } = await cdp.send("Page.getInstallabilityErrors");
      assert.deepEqual(installabilityErrors, []);
      // the app it installs is this same browser with these same cookies: starting at its start address is coming home
      const app = await context.newPage();
      await app.goto(new URL(manifest.start_url, server.base).href);
      await app.waitForFunction(() => window.__room?.().phase === "in");
      assert.equal((await state(app)).me, "a");
    } finally {
      await context.close();
      rmSync(profile, { recursive: true, force: true });
    }
  });

  for (const [who, name] of [["a", "Ana"], ["b", "Ben"]]) {
    test(`${name}'s app in Safari lets ${name} in with no cookies at all, and leaves no key in the address`, async () => {
      // what Safari's own reading of the manifest gets, whether or not it brings the cookie along
      let read;
      const inSafari = await enter(safari, links[who], { prepare: (c) => c.on("response", (r) => new URL(r.url()).pathname === "/app.webmanifest" && (read = r)) });
      await until(() => read, "Safari read the manifest");
      assert.equal(read.status(), 200);
      const { start_url } = await manifestAsSeenBy(inSafari.page);
      assert.equal(start_url, `/enter?k=${keyOf(links[who])}`);
      await inSafari.context.close();
      for (const browser of [safari, chrome]) {
        const fresh = await browser.newContext();
        assert.deepEqual(await fresh.cookies(), []);
        const page = await fresh.newPage();
        const asked = [];
        page.on("request", (r) => asked.push(r));
        await page.goto(new URL(start_url, server.base).href);
        await page.waitForFunction(() => window.__room?.().phase === "in");
        assert.equal((await state(page)).me, who);
        assert.equal(page.url(), `${server.base}/`);
        const left = await page.evaluate(() => JSON.stringify([location.href, document.referrer, performance.getEntriesByType("navigation"), { ...localStorage }, { ...sessionStorage }, history.state]));
        assert.ok(!left.includes(keyOf(links[who])), "the page knows nothing of the key it came in with");
        // and no later request carries it along as the place it came from
        for (const r of asked.slice(1)) assert.ok(!((await r.allHeaders()).referer ?? "").includes("enter"), r.url());
        await fresh.close();
      }
      assert.ok(!server.log().includes(keyOf(links[who])), "nor does the server write it down");
    });
  }

  test("a stranger's browser is told nothing", async () => {
    const res = await fetch(`${server.base}/app.webmanifest`);
    assert.equal(res.status, 401);
    assert.match(res.headers.get("cache-control"), /no-store/);
  });
});

describe("keep it handy", () => {
  const openIt = async (page) => {
    await page.click(".drawer-btn");
    await page.click('.pull:has-text("keep it handy")');
    return page.locator(".panel-handy");
  };

  test("the drawer says how, in the words of the browser being used", async () => {
    const inSafari = await enter(safari, links.a);
    assert.match(await (await openIt(inSafari.page)).innerText(), /File, then Add to Dock/);
    await inSafari.context.close();
    const inChrome = await enter(chrome, links.a);
    const panel = await openIt(inChrome.page);
    assert.match(await panel.innerText(), /Cast, save, and share, and choose the line that starts with Install[\s\S]*may tell Google the room's address, but not your key/);
    await wait(1800); // for the picture: the room is still coming up out of the dark
    await inChrome.page.screenshot({ path: join(shots, "handy-chrome.png") });
    assert.deepEqual(inChrome.errors, []);
    await inChrome.context.close();

    const phones = {
      iphone: ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1", /Add to Home Screen/, /Google/],
      android: ["Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36", /Install or Add to Home screen[\s\S]*tells Google the room's address, but not your key/, /Dock/],
    };
    for (const [name, [userAgent, says, never]] of Object.entries(phones)) {
      const context = await chrome.newContext({ userAgent, viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
      const page = await context.newPage();
      await page.goto(links.b);
      await page.waitForSelector(".thing-tile");
      const text = await (await openIt(page)).innerText();
      assert.match(text, says);
      assert.doesNotMatch(text, never);
      await wait(300);
      await page.screenshot({ path: join(shots, `handy-${name}.png`) });
      await context.close();
    }
  });

  test("in the drawer its picture stands in line with the others, also where its name takes two lines", async () => {
    const phone = await enter(chrome, links.b, { viewport: { width: 390, height: 780 }, touch: true });
    await phone.page.click(".drawer-btn");
    await wait(400);
    // each row of the drawer, as the middles of the pictures in it (what stands beside what changes with what there is to pull out)
    const rows = await phone.page.locator(".pull").evaluateAll((pulls) => {
      const rows = new Map();
      for (const p of pulls) {
        const r = p.querySelector(".art").getBoundingClientRect();
        const top = Math.round(p.getBoundingClientRect().top);
        rows.set(top, [...(rows.get(top) ?? []), { name: p.textContent, y: Math.round(r.y + r.height / 2) }]);
      }
      return [...rows].sort((a, b) => a[0] - b[0]).map(([, row]) => row);
    });
    assert.ok(rows.flat().some((p) => p.name === "keep it handy"), "it is there");
    for (const row of rows) assert.equal(new Set(row.map((p) => p.y)).size, 1, `in line: ${JSON.stringify(row)}`);
    const steps = rows.slice(1).map((row, i) => row[0].y - rows[i][0].y);
    assert.ok(Math.max(...steps) - Math.min(...steps) <= 14, `the rows are about as far apart: ${steps}`);
    await phone.page.screenshot({ path: join(shots, "handy-drawer.png") });
    await phone.context.close();
  });

  test("when the browser offers to do it, one button asks the browser, and no banner appears by itself", async () => {
    const ana = await enter(chrome, links.a);
    const kept = await ana.page.evaluate(() => {
      const offer = new Event("beforeinstallprompt", { cancelable: true });
      offer.prompt = () => {
        window.__asked = (window.__asked ?? 0) + 1;
        return Promise.resolve({ outcome: "accepted" });
      };
      window.dispatchEvent(offer);
      return offer.defaultPrevented;
    });
    assert.equal(kept, true);
    const panel = await openIt(ana.page);
    await wait(1800);
    await ana.page.screenshot({ path: join(shots, "handy-offered.png") });
    await panel.locator("button.solid").click();
    await until(() => ana.page.evaluate(() => window.__asked === 1), "the browser was asked");
    await until(async () => (await state(ana.page)).panel === null, "the drawer closed after a yes");
    assert.deepEqual(ana.errors, []);
    await ana.context.close();
  });

  test("the app itself does not offer it", async () => {
    // Chrome's own app window: no tabs, no address, and the page is told so
    const profile = mkdtempSync(join(tmpdir(), "room-profile-"));
    const context = await chromium.launchPersistentContext(profile, { channel: "chrome", headless: true, args: [`--app=${links.a}`] });
    try {
      const app = context.pages()[0] ?? (await context.waitForEvent("page"));
      await app.waitForFunction(() => window.__room?.().phase === "in");
      assert.equal(await app.evaluate(() => matchMedia("(display-mode: standalone)").matches), true);
      await app.click(".drawer-btn");
      await app.waitForSelector('.pull:has-text("my key")');
      assert.equal(await app.locator('.pull:has-text("keep it handy")').count(), 0);
    } finally {
      await context.close();
      rmSync(profile, { recursive: true, force: true });
    }
  });
});

describe("the app's window", () => {
  test("on an iPhone the bar and the room keep clear of the strip along the bottom", async () => {
    const phone = await enter(chrome, links.b, { viewport: { width: 393, height: 852 }, touch: true });
    const cdp = await phone.context.newCDPSession(phone.page);
    const barBefore = await phone.page.locator(".bar").boundingBox();
    await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 59, bottom: 34, left: 0, right: 0 } });
    await phone.page.reload();
    await phone.page.waitForSelector(".thing-tile");
    const bar = await phone.page.locator(".bar").boundingBox();
    assert.equal(Math.round(bar.y + bar.height), 852 - 34);
    const s = await state(phone.page);
    assert.equal(s.vh, 852 - (34 - 16), "the room gives up exactly as much as the bar moved");
    assert.equal(Math.round(barBefore.y - bar.y), 34 - 16);
    // and the painted room still fills the whole screen, exactly behind what hangs on it
    const painted = await phone.page.$eval("canvas.room-picture", (c) => ({ shape: c.width / c.height, box: c.getBoundingClientRect().height }));
    assert.equal(painted.box, 852);
    assert.ok(Math.abs(painted.shape - 393 / 852) < 0.01, `painted at the shape of the screen (${painted.shape})`);
    // a notice comes in below the clock and the camera
    await phone.page.evaluate(() => document.querySelector(".notices").append(Object.assign(document.createElement("div"), { className: "notice", textContent: "a notice" })));
    await wait(400); // it bounces a little as it arrives
    assert.ok((await phone.page.locator(".notice").boundingBox()).y >= 59);
    await phone.page.click(".drawer-btn");
    await wait(400);
    await phone.page.screenshot({ path: join(shots, "app-iphone.png") });
    await phone.context.close();
  });

  test("pulling down does not load the page again, and a drag across the words selects nothing", async () => {
    const phone = await enter(chrome, links.b, { viewport: { width: 390, height: 780 }, touch: true });
    assert.deepEqual(
      await phone.page.evaluate(() => [document.documentElement, document.body].map((el) => getComputedStyle(el).overscrollBehaviorY)),
      ["none", "none"],
    );
    await phone.context.close();
    const ana = await enter(chrome, links.a);
    await ana.page.click(".drawer-btn");
    await ana.page.click('.pull:has-text("keep it handy")');
    const words = await ana.page.locator(".panel-handy .hint").first().boundingBox();
    await ana.page.mouse.move(words.x + 4, words.y + 6);
    await ana.page.mouse.down();
    await ana.page.mouse.move(words.x + words.width - 10, words.y + words.height - 6, { steps: 5 });
    await ana.page.mouse.up();
    assert.equal(await ana.page.evaluate(() => String(getSelection())), "");
    await ana.context.close();
  });
});

describe("the screen stays on", () => {
  /** Stands in for the browser's own wake lock, and keeps count of what is held. */
  const pretendLock = (context) =>
    context.addInitScript(() => {
      const locks = [];
      window.__held = () => locks.filter((l) => !l.released).length;
      window.__asks = 0;
      window.__refuse = false;
      window.__letGo = () => locks.filter((l) => !l.released).forEach((l) => l.release());
      Object.defineProperty(navigator, "wakeLock", {
        configurable: true,
        value: {
          async request(type) {
            window.__asks += 1;
            if (window.__onlyJustAfterATouch && !window.event?.isTrusted) throw new DOMException("no", "NotAllowedError");
            if (type !== "screen" || window.__refuse || document.visibilityState !== "visible") throw new DOMException("no", "NotAllowedError");
            const lock = new EventTarget();
            lock.released = false;
            lock.release = async () => {
              if (lock.released) return;
              lock.released = true;
              lock.dispatchEvent(new Event("release"));
            };
            locks.push(lock);
            return lock;
          },
        },
      });
    });
  const held = (page) => page.evaluate(() => window.__held());
  const press = (page, label) => page.click(`.tile.mine button[aria-label="${label}"]`);
  /** Pretend the page went out of sight, or came back. A real browser lets go of the lock by itself when it does. */
  const seen = (page, visible) =>
    page.evaluate((v) => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (v ? "visible" : "hidden") });
      if (!v) window.__letGo();
      document.dispatchEvent(new Event("visibilitychange"));
    }, visible);

  let ana, ben;
  before(async () => {
    ana = await enter(chrome, links.a, { prepare: pretendLock });
    ben = await enter(chrome, links.b, { prepare: pretendLock });
  });
  after(async () => {
    await ana?.context.close();
    await ben?.context.close();
  });

  test("being in the room together leaves the screen to do as it likes", async () => {
    await wait(300);
    assert.equal(await held(ana.page), 0);
    assert.equal(await ana.page.evaluate(() => window.__asks), 0);
  });

  test("a call holds both screens, once each, and lets go when the last camera and microphone are off", async () => {
    await press(ana.page, "turn camera on");
    await until(async () => (await held(ana.page)) === 1, "Ana's screen is held");
    await until(async () => (await held(ben.page)) === 1, "so is Ben's: he is looking at her");
    await press(ana.page, "turn microphone on");
    await until(async () => (await state(ana.page)).mic, "the microphone is on");
    await press(ana.page, "turn camera off");
    await wait(300);
    assert.equal(await held(ana.page), 1, "still talking");
    await press(ana.page, "turn microphone off");
    await until(async () => (await held(ana.page)) === 0, "Ana's screen is let go");
    await until(async () => (await held(ben.page)) === 0, "and Ben's");
  });

  test("it is taken again when the page is looked at again, and not if the call ended meanwhile", async () => {
    await press(ana.page, "turn microphone on");
    await until(async () => (await held(ana.page)) === 1, "held");
    await seen(ana.page, false);
    assert.equal(await held(ana.page), 0);
    await seen(ana.page, true);
    await until(async () => (await held(ana.page)) === 1, "held again");
    await seen(ana.page, false);
    await press(ana.page, "turn microphone off");
    await until(async () => !(await state(ana.page)).mic, "the microphone is off");
    await seen(ana.page, true);
    await wait(200);
    assert.equal(await held(ana.page), 0);
  });

  test("a browser that says no is not pestered, only asked again at the next touch", async () => {
    await ana.page.evaluate(() => ((window.__refuse = true), (window.__asks = 0)));
    await press(ana.page, "turn microphone on");
    await until(async () => (await state(ana.page)).mic, "the microphone is on");
    await ben.page.mouse.move(300, 300);
    await ben.page.mouse.move(600, 400, { steps: 20 }); // plenty of news from the other side
    await wait(400);
    const asks = await ana.page.evaluate(() => window.__asks);
    assert.ok(asks >= 1 && asks <= 3, `asked ${asks} times`);
    await ana.page.evaluate(() => (window.__refuse = false));
    await ana.page.mouse.click(640, 30);
    await until(async () => (await held(ana.page)) === 1, "held after a touch");
    await press(ana.page, "turn microphone off");
    await until(async () => (await held(ana.page)) === 0, "let go");
  });

  test("a film holds it too, for as long as it plays", async () => {
    for (const d of [ana, ben]) await d.context.route(/youtube|ytimg|google/, (r) => r.abort());
    await ana.page.evaluate(() => {
      const dt = new DataTransfer();
      dt.setData("text/plain", "https://www.youtube.com/watch?v=aqz-KE-bpKQ");
      window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    const film = await until(async () => (await objects(ben.page)).find((o) => o.type === "activity" && o.props.activity === "video"), "the film is in the room");
    assert.equal(await held(ana.page), 0, "a film that is only standing there does not count");
    // what the player says when someone presses play or pause, said here over a second line of Ana's
    const playing = (on, ago = 0) =>
      ana.page.evaluate(
        ([id, on, ago]) =>
          new Promise((done) => {
            const ws = new WebSocket(`${location.origin.replace("http", "ws")}/ws`);
            ws.onmessage = () => {
              ws.onmessage = null;
              ws.send(JSON.stringify({ t: "ops", ops: [{ op: "patch", id, state: { playing: on, at: Date.now() - ago } }] }));
              setTimeout(() => (ws.close(), done()), 200);
            };
          }),
        [film.id, on, ago],
      );
    await playing(true);
    for (const d of [ana, ben]) await until(async () => (await held(d.page)) === 1, "held while it plays");
    await playing(false);
    for (const d of [ana, ben]) await until(async () => (await held(d.page)) === 0, "let go when it stops");
    await playing(true, 6 * 3_600_000);
    await until(async () => (await objects(ana.page)).find((o) => o.id === film.id).props.state.playing, "it says it is playing");
    await wait(200);
    for (const d of [ana, ben]) assert.equal(await held(d.page), 0, "but one left running since this morning keeps nobody's screen on");
    await playing(false);
  });

  /** Someone whose browser asks about the camera, and waits until the test has answered. */
  const asked = (link, more = () => {}) =>
    enter(chrome, link, {
      prepare: async (context) => {
        await pretendLock(context);
        await context.addInitScript(() => {
          const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
          navigator.mediaDevices.getUserMedia = (what) =>
            new Promise((yes, no) => (window.__answer = (ok) => (ok ? yes(real(what)) : no(new DOMException("no", "NotAllowedError")))));
        });
        await context.addInitScript(more);
      },
    });

  test("a camera that is refused leaves nothing held", async () => {
    const cai = await asked(links.a);
    await press(cai.page, "turn camera on");
    await until(() => cai.page.evaluate(() => !!window.__answer), "the browser asks about the camera");
    await cai.page.evaluate(() => window.__answer(false));
    await until(async () => !(await state(cai.page)).camPending, "the answer was no");
    await until(async () => (await held(cai.page)) === 0, "nothing is held");
    await wait(200);
    assert.equal(await held(cai.page), 0);
    await cai.context.close();
  });

  test("a question about the camera that nobody answers does not hold the screen for long", async () => {
    const cai = await enter(chrome, links.a, {
      prepare: async (context) => {
        await pretendLock(context);
        await context.addInitScript(() => (navigator.mediaDevices.getUserMedia = () => new Promise(() => {})));
        await context.clock.install();
      },
    });
    await press(cai.page, "turn camera on");
    await until(async () => (await held(cai.page)) === 1, "held while the browser asks");
    await cai.page.clock.runFor(80_000);
    assert.equal(await held(cai.page), 0);
    await cai.context.close();
  });

  test("Safari only agrees just after a touch, and the press on the camera button is that touch", async () => {
    const cai = await asked(links.a, () => (window.__onlyJustAfterATouch = true));
    await press(cai.page, "turn camera on");
    await until(() => cai.page.evaluate(() => !!window.__answer), "the browser asks about the camera");
    await wait(300);
    await cai.page.evaluate(() => window.__answer(true));
    await until(async () => (await state(cai.page)).cam, "the camera is on");
    await wait(200);
    assert.equal(await held(cai.page), 1);
    await cai.context.close();
  });

  test("when the line to the room drops it holds on for a minute, then lets go, and takes it again when the room is back", async () => {
    const cai = await enter(chrome, links.a, {
      prepare: async (context) => {
        await pretendLock(context);
        await context.clock.install();
      },
    });
    await press(cai.page, "turn microphone on");
    await until(async () => (await held(cai.page)) === 1, "held");
    await until(async () => (await state(cai.page)).mic, "and it is on"); // (the screen is held from the press; the microphone takes a moment)
    await server.stop();
    await until(async () => (await state(cai.page)).phase === "away", "the room is away");
    await cai.page.clock.runFor(20_000);
    assert.equal(await held(cai.page), 1, "a line that only blinks lets nothing go");
    await press(cai.page, "turn microphone off");
    await until(async () => (await held(cai.page)) === 0, "unless she turns the microphone off herself");
    await press(cai.page, "turn microphone on");
    await until(async () => (await held(cai.page)) === 1, "and on again");
    await cai.page.clock.runFor(80_000);
    assert.equal((await state(cai.page)).mic, true);
    assert.equal(await held(cai.page), 0, "but there is nobody to talk to");
    server = await startServer({ data: server.data, port: server.port });
    await cai.page.clock.runFor(5000);
    await until(async () => (await state(cai.page)).phase === "in", "back in the room");
    await until(async () => (await held(cai.page)) === 1, "held again");
    await cai.context.close();
  });
});
