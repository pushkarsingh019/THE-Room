// A window that one of the two is showing: any tab or window of their computer, live on the wall for both.
// What the browser's own "what do you want to show?" gives back is drawn here (see fakewindow.mjs).
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";
import { standInWindow } from "./fakewindow.mjs";
import { dyingLine, enter, launch, objects, setUp, shots, startServer, state, wait } from "./helpers.mjs";

mkdirSync(shots, { recursive: true });
const until = async (fn, what, ms = 10000) => {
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

let server, links, chrome, a, b;
const hung = async (d) => (await objects(d.page)).find((o) => o.props.activity === "window" && !o.boxed) ?? null;
const seen = (d) => d.page.locator(".activity-window").count();
/** Start showing something, the way a person does it. */
const showIt = async (d, what = {}) => {
  await d.page.evaluate((w) => (window.__next = w), what);
  if ((await state(d.page)).panel !== "drawer") await d.page.click(".drawer-btn");
  await d.page.click('.pull:has-text("a window")');
};
const press = (d, words) => d.page.click(`.activity-window button:has-text("${words}")`);
/** What this device is being given of the other person's window: new pictures counted, not a clock that runs on by itself. */
const arriving = (d) =>
  d.page.evaluate(async () => {
    const v = document.querySelector("video[data-window]");
    if (!v) return null;
    let n = 0;
    const count = () => (n++, v.requestVideoFrameCallback(count));
    v.requestVideoFrameCallback(count);
    const before = (await window.__callReport())[0]?.window;
    await new Promise((r) => setTimeout(r, 900));
    const r = (await window.__callReport())[0]?.window;
    return { pictures: n, sound: r && r.loudness > (before?.loudness ?? 0) ? r.audioPackets - (before?.audioPackets ?? 0) : 0, muted: v.muted, paused: v.paused, w: v.videoWidth, h: v.videoHeight, codec: r?.codec };
  });
const capturing = (d) => d.page.evaluate(() => !!window.__window && window.__window.stream.getTracks().some((t) => t.readyState === "live"));
const cinema = (d) => d.page.locator(".room.cinema").count();
const gone = async (d, what) => {
  await until(async () => (await seen(d)) === 0 && !(await hung(d)), what);
  assert.equal((await objects(d.page)).filter((o) => o.props.activity === "window").length <= 1, true, "never more than one");
};

before(async () => {
  server = await startServer();
  links = await setUp(server);
  chrome = await launch();
});
after(async () => {
  await chrome?.close();
  await server?.stop({ wipe: true });
});
const both = async () => {
  a = await enter(chrome, links.a, { prepare: (c) => standInWindow(c) });
  b = await enter(chrome, links.b, { prepare: (c) => standInWindow(c) });
};
const leave = async () => {
  for (const d of [a, b]) await d?.context.close().catch(() => {});
};

describe("the first window a room has ever had", () => {
  test("started by both at the very same moment: one of them stays, and whoever has it goes on showing it", async () => {
    const far = (c) =>
      c.routeWebSocket(/\/ws(\?|$)/, (ws) => {
        const server = ws.connectToServer();
        ws.onMessage((m) => setTimeout(() => server.send(m), 60));
        server.onMessage((m) => setTimeout(() => ws.send(m), 60));
      });
    const prepare = async (c) => (await standInWindow(c), await far(c));
    a = await enter(chrome, links.a, { prepare });
    b = await enter(chrome, links.b, { prepare });
    for (const d of [a, b]) {
      await d.page.click(".drawer-btn");
      await d.page.waitForSelector('.pull:has-text("a window")');
    }
    const click = (d) => d.page.evaluate(() => [...document.querySelectorAll(".pull")].find((x) => x.innerText.includes("a window")).click());
    await Promise.all([click(a), click(b)]);
    await wait(1500);
    const ids = await Promise.all([a, b].map(async (d) => (await objects(d.page)).filter((o) => o.props.activity === "window").map((o) => o.props.state.id)));
    assert.equal(ids[0].length, 1, "one window in the room");
    assert.deepEqual(ids[0], ids[1], "the same for both");
    assert.deepEqual([await capturing(a), await capturing(b)].sort(), [false, true]);
    const [winner, loser] = (await capturing(a)) ? [a, b] : [b, a];
    assert.equal((await state(winner.page)).showId, ids[0][0]);
    await until(async () => (await arriving(loser))?.pictures > 5, "live for the other");
    await press(winner, "stop");
    await gone(a, "and gone when it is stopped");
    await gone(b, "from both walls");
    await leave();
  });
});

describe("showing a window", () => {
  before(both);
  after(leave);

  test("a press in the drawer hangs it on the wall for both, moving and with its sound", async () => {
    await showIt(a);
    const { asked, active } = await until(() => a.page.evaluate(() => window.__shown[0]), "the browser was asked");
    assert.equal(active, true, "straight from a press, or a real browser would refuse");
    assert.deepEqual([asked.selfBrowserSurface, asked.surfaceSwitching, asked.systemAudio, asked.video.displaySurface], ["exclude", "include", "include", "browser"]);
    assert.deepEqual([asked.audio.echoCancellation, asked.audio.noiseSuppression, asked.audio.restrictOwnAudio], [false, false, true]);
    const got = await until(async () => {
      const r = await arriving(b);
      return r && r.pictures > 5 && r.sound > 20 ? r : null;
    }, "moving pictures and sound at Ben's");
    assert.equal(got.muted, false, "Ben hears it");
    assert.equal(got.paused, false);
    const own = await arriving(a);
    assert.ok(own.pictures > 5, "Ana sees it on her wall too");
    assert.equal(own.muted, true, "and does not hear it twice");
    assert.match(await b.page.locator(".activity-window .activity-title").innerText(), /Ana's window/);
    // nothing else was turned on for it, and her voice line stays silent
    assert.deepEqual([(await state(a.page)).cam, (await state(a.page)).mic], [false, false]);
    assert.equal((await b.page.evaluate(() => window.__callReport()))[0].framesDecoded, 0);
  });

  test("it takes the shape of what is shown, and text arrives at its full size", async () => {
    const o = await hung(b);
    assert.ok(Math.abs(o.w / (o.h - 38) - 1.6) < 0.03, `the shape of a 1600 by 1000 page: ${o.w} x ${o.h}`);
    await until(async () => (await arriving(b)).w === 1600, "all 1600 pixels of the page", 20000);
    // the page is made narrower: so is what hangs on the wall, on both screens
    await a.page.evaluate(() => window.__window.resize(800, 1000));
    const narrow = await until(async () => {
      const n = await hung(b);
      return Math.abs(n.w / (n.h - 38) - 0.8) < 0.03 ? n : null;
    }, "the new shape on Ben's wall");
    assert.ok(Math.abs(narrow.x + narrow.w / 2 - (o.x + o.w / 2)) < 2, "in the same place");
    await a.page.evaluate(() => window.__window.resize(1600, 1000));
    await until(async () => Math.abs((await hung(b)).w / ((await hung(b)).h - 38) - 1.6) < 0.03, "and back");
  });

  test("the person it is shown to can move it and make it bigger, and it keeps its shape", async () => {
    const o = await hung(a);
    const box = await b.page.locator(".activity-window .window-glass").boundingBox();
    await b.page.mouse.move(box.x + 100, box.y + 80);
    await b.page.mouse.down();
    await b.page.mouse.move(box.x + 140, box.y + 110, { steps: 4 });
    await b.page.mouse.up();
    await until(async () => (await hung(a)).x > o.x + 20, "moved on Ana's screen too");
    const grip = await b.page.locator('[data-handle="resize"]').boundingBox();
    await b.page.mouse.move(grip.x + 10, grip.y + 10);
    await b.page.mouse.down();
    await b.page.mouse.move(grip.x + 90, grip.y + 60, { steps: 4 });
    await b.page.mouse.up();
    const big = await until(async () => {
      const n = await hung(a);
      return n.w > o.w + 60 ? n : null;
    }, "bigger on Ana's screen too");
    assert.ok(Math.abs(big.w / (big.h - 38) - 1.6) < 0.03, `the picture still fills it: ${big.w} x ${big.h}`);
  });

  test("either can say that it is a film: the lights go down for both, and it is sent as one", async () => {
    assert.equal((await cinema(a)) + (await cinema(b)), 0);
    await press(b, "this is a film");
    await until(async () => (await cinema(a)) + (await cinema(b)) === 2, "lights down on both screens");
    await until(() => a.page.evaluate(() => window.__window.stream.getVideoTracks()[0].contentHint === "motion"), "Ana's browser is told");
    await press(a, "this is a film");
    await until(async () => (await cinema(a)) + (await cinema(b)) === 0, "lights up again on both");
    await until(() => a.page.evaluate(() => window.__window.stream.getVideoTracks()[0].contentHint === "text"), "sent as text again");
  });

  test("filling the screen with it is for this screen only", async () => {
    await b.page.click('.activity-window button[aria-label="fill my screen with it"]');
    await until(() => b.page.evaluate(() => !!document.fullscreenElement), "Ben's screen filled");
    assert.equal(await a.page.evaluate(() => !!document.fullscreenElement), false);
    assert.equal(Object.values((await state(a.page)).peers)[0].focus, null, "and Ana is not told");
    const [was, view] = [await hung(a), JSON.stringify((await state(b.page)).view)];
    await b.page.mouse.move(500, 300);
    await b.page.mouse.down();
    await b.page.mouse.move(620, 380, { steps: 4 });
    await b.page.mouse.up();
    await b.page.mouse.wheel(0, 60);
    await b.page.keyboard.press("Backspace");
    await wait(300);
    assert.deepEqual([(await hung(a)).x, (await hung(a)).y], [was.x, was.y], "what is done there does not move the room behind it");
    assert.equal(JSON.stringify((await state(b.page)).view), view);
    await b.page.click(".window-back");
    await until(() => b.page.evaluate(() => !document.fullscreenElement), "back in the room");
  });

  test("somebody who reloads finds it there again", async () => {
    await b.page.reload();
    await until(async () => {
      const r = await arriving(b);
      return r && r.pictures > 5 && r.sound > 20;
    }, "moving pictures and sound at Ben's again", 15000);
  });

  test("stopping takes it down for both, and the box does not offer an empty window", async () => {
    await press(a, "stop");
    await gone(a, "gone from Ana's wall");
    await gone(b, "gone from Ben's wall");
    assert.equal(await capturing(a), false, "her browser has stopped looking");
    await b.page.click(".drawer-btn");
    assert.equal((await b.page.locator('.pull:has-text("the box")').innerText()).trim(), "the box");
    await b.page.click('.pull:has-text("the box")');
    assert.equal(await b.page.locator(".box-list li").count(), 0);
    await b.page.click(".drawer-btn");
  });

  test("the browser's own stop button does the same", async () => {
    await showIt(a, { kind: "film", w: 1280, h: 720 });
    await until(async () => (await arriving(b))?.pictures > 5, "showing again");
    await a.page.evaluate(() => {
      const t = window.__window.stream.getVideoTracks()[0];
      t.stop();
      t.dispatchEvent(new Event("ended"));
    });
    await gone(b, "gone from Ben's wall");
    assert.deepEqual([(await state(a.page)).showId, (await state(a.page)).show], [null, null]);
    assert.deepEqual([...a.errors, ...b.errors], []);
  });
});

describe("two people, one window", () => {
  before(both);
  after(leave);
  beforeEach(async () => {
    for (const d of [a, b]) if ((await state(d.page)).showId) await press(d, "stop");
    await gone(a, "nothing shown");
    await gone(b, "nothing shown");
  });

  test("when the other starts showing, theirs takes its place and the first is let go", async () => {
    await showIt(a);
    await until(async () => (await arriving(b))?.pictures > 5, "Ana's at Ben's");
    await showIt(b, { kind: "film", w: 1280, h: 720 });
    await until(async () => (await arriving(a))?.w === 1280 && (await arriving(a)).pictures > 5, "Ben's at Ana's");
    assert.match(await a.page.locator(".activity-window .activity-title").innerText(), /Ben's window/);
    assert.equal(await capturing(a), false, "Ana's browser has stopped looking");
    assert.equal(await capturing(b), true);
    await wait(4600); // longer than a window nobody is showing is left up
    assert.equal((await seen(a)) + (await seen(b)), 2, "and it stays");
  });

  test("both at the very same moment: one of them stays, on both walls", async () => {
    for (const d of [a, b]) {
      await d.page.click(".drawer-btn");
      await d.page.waitForSelector('.pull:has-text("a window")');
    }
    const click = (d) => d.page.evaluate(() => [...document.querySelectorAll(".pull")].find((x) => x.innerText.includes("a window")).click());
    await Promise.all([click(a), click(b)]);
    await until(async () => (await capturing(a)) !== (await capturing(b)), "one of the two has let go");
    await wait(1000);
    const ids = await Promise.all([a, b].map(async (d) => (await hung(d))?.props.state.id));
    assert.ok(ids[0] && ids[0] === ids[1], "the same one on both walls");
    const [winner, loser] = (await capturing(a)) ? [a, b] : [b, a];
    assert.equal((await state(winner.page)).showId, ids[0]);
    await until(async () => (await arriving(loser))?.pictures > 5, "and it is live for the other");
  });

  test("putting it away in the box stops it, whoever does it", async () => {
    await showIt(a);
    await until(async () => (await arriving(b))?.pictures > 5, "showing");
    await b.page.click(".activity-window .window-glass", { position: { x: 60, y: 60 } });
    await b.page.click('.toolbar button[aria-label="put away in the box"]');
    await until(async () => !(await capturing(a)), "Ana's browser has stopped looking");
    await gone(a, "gone from both walls");
  });

  test("someone who changes their mind when the browser asks is not told off, and nothing happens", async () => {
    await showIt(a, { refuse: true });
    await until(() => a.page.evaluate(() => window.__shown.length > 0), "asked");
    await wait(400);
    assert.equal((await state(a.page)).toast, null);
    assert.equal(await seen(b), 0);
  });

  test("the person showing it is told once, plainly, when there is no sound with it", async () => {
    await showIt(a, { sound: false });
    await until(async () => /Ben sees this without its sound/.test((await state(a.page)).toast?.text ?? ""), "a plain line for Ana");
    assert.equal((await state(b.page)).toast, null, "and nothing for Ben");
  });

  test("and when all that comes through is black", async () => {
    await showIt(a, { kind: "black" });
    await until(async () => /comes through black/.test((await state(a.page)).toast?.text ?? ""), "a plain line for Ana", 14000);
    await until(async () => (await state(a.page)).toast === null, "it goes by itself");
    await wait(2500);
    assert.equal((await state(a.page)).toast, null, "and it is not said again");
  });
});

describe("when whoever is showing it goes", () => {
  beforeEach(both);
  const showing = async (d = a, to = b) => {
    await showIt(d);
    await until(async () => (await arriving(to))?.pictures > 5, "showing");
  };

  test("closing the page takes it down", async () => {
    await showing();
    await a.page.goto("about:blank");
    await gone(b, "gone from Ben's wall");
    await leave();
  });

  test("a device that just vanishes: the other's room puts the window away", async () => {
    await showing();
    // (closing the context says nothing to the page, like a lid that is shut)
    await a.context.close();
    await until(async () => (await seen(b)) === 0, "it is not shown for a moment longer than she is there");
    await gone(b, "and it is back in the box");
    await leave();
  });

  test("her line to the room dies without the room noticing, and she is back at once: he sees it from where she is now", async () => {
    let line;
    await a.context.close();
    a = await enter(chrome, links.a, {
      prepare: async (c) => {
        await standInWindow(c);
        line = await dyingLine(c);
      },
    });
    await showing();
    const { session } = await state(a.page);
    await line.die();
    await until(async () => (await state(a.page)).phase === "in" && (await state(a.page)).session !== session, "Ana is back");
    await until(async () => Object.values((await state(b.page)).peers).filter((p) => p.show).length === 1, "she is showing it from where she is now, and only from there", 3000);
    const arrives = () =>
      b.page.evaluate(async () => {
        const v = document.querySelector("video[data-window]");
        let n = 0;
        const count = () => (n++, v?.requestVideoFrameCallback(count));
        v?.requestVideoFrameCallback(count);
        await new Promise((r) => setTimeout(r, 700));
        return n;
      });
    await until(async () => (await arrives()) > 5, "moving pictures at Ben's");
    await leave();
  });

  test("the line to the room drops and comes back: it goes on being shown", async () => {
    const line = {};
    await a.context.close();
    a = await enter(chrome, links.a, {
      prepare: async (c) => {
        await standInWindow(c);
        await c.routeWebSocket(/\/ws(\?|$)/, (ws) => {
          line.ws = ws;
          line.server = ws.connectToServer();
        });
      },
    });
    await showing();
    const id = (await state(a.page)).showId;
    const session = (await state(a.page)).session;
    await a.context.setOffline(true);
    await line.ws.close();
    await line.server.close();
    await until(async () => (await seen(b)) === 0 && !(await hung(b)), "Ben's room has put it away", 12000);
    await a.context.setOffline(false);
    await until(async () => (await state(a.page)).phase === "in" && (await state(a.page)).session !== session, "Ana is back", 15000);
    await until(async () => (await arriving(b))?.pictures > 5, "and so is her window", 15000);
    assert.equal((await hung(b)).props.state.id, id);
    await leave();
  });
});

describe("other browsers", () => {
  test("Safari's engine sees and hears a window that Chrome shows", async (t) => {
    const safari = await launch("webkit");
    try {
      a = await enter(chrome, links.a, { prepare: (c) => standInWindow(c) });
      b = await enter(safari, links.b);
      if (!(await b.page.evaluate(() => typeof RTCPeerConnection === "function"))) return t.skip("this WebKit build has no calls");
      await b.page.mouse.click(60, 60);
      await showIt(a);
      const got = await until(async () => {
        const r = await arriving(b);
        return r && r.pictures > 5 && r.sound > 20 ? r : null;
      }, "moving pictures and sound", 20000);
      assert.equal(got.paused, false);
      await b.page.screenshot({ path: join(shots, "safari-window.png") });
    } finally {
      await leave();
      await safari.close();
    }
  });

  test("where the browser holds sound back until the page is touched, the picture is there at once and one touch brings the sound", async () => {
    a = await enter(chrome, links.a, { prepare: (c) => standInWindow(c) });
    await showIt(a);
    // The browser's own rule, written out: these tests look into the page, which Chrome takes for a touch.
    const untouched = (c) =>
      c.addInitScript(() => {
        let touched = false;
        window.addEventListener("pointerdown", () => (touched = true), true);
        const play = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function () {
          if (this.muted || touched) return play.call(this);
          this.pause();
          return Promise.reject(new DOMException("play() failed because the user didn't interact with the document first.", "NotAllowedError"));
        };
      });
    b = await enter(chrome, links.b, { prepare: untouched });
    const got = await until(async () => {
      const r = await arriving(b);
      return r?.pictures > 5 ? r : null;
    }, "the picture");
    assert.equal(got.muted, true);
    await b.page.click('.notice:has-text("tap to hear Ana")');
    await until(async () => !(await arriving(b)).muted && (await arriving(b)).pictures > 5, "with its sound");
    assert.equal(await b.page.locator(".notice").count(), 0, "and the note is gone");
    await leave();
  });

  test("a browser that cannot show a window does not offer it, and still sees one", async () => {
    a = await enter(chrome, links.a, { prepare: (c) => standInWindow(c) });
    b = await enter(chrome, links.b, { prepare: (c) => c.addInitScript(() => delete MediaDevices.prototype.getDisplayMedia) });
    await b.page.click(".drawer-btn");
    assert.equal(await b.page.locator('.pull:has-text("a window")').count(), 0);
    await b.page.click(".drawer-btn");
    await showIt(a);
    await until(async () => (await arriving(b))?.pictures > 5, "he sees hers");
    await leave();
  });
});
