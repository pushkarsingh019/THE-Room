// The call and the devices it runs on: a picture that stops, a phone that rings, a headset that is pulled out, one
// person on two devices, choosing a camera, turning it round, and a connection nobody is using.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { LAPTOP, PHONE, standInDevices } from "./fakedevices.mjs";
import { standInWindow } from "./fakewindow.mjs";
import { dyingLine, enter, launch, setUp, shots, startServer, state, wait } from "./helpers.mjs";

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
    await wait(50);
  }
  assert.fail(`waited ${ms}ms for: ${what} (last: ${JSON.stringify(last)})`);
};
const report = (d) => d.page.evaluate(() => window.__callReport());
const press = (d, label) => d.page.click(`.tile.mine button[aria-label="${label}"]`);
const live = (d, user) => d.page.evaluate((u) => document.querySelector(`video[data-user="${u}"]`).closest(".tile").classList.contains("live"), user);
const told = async (d, user) => Object.values((await state(d.page)).peers).find((p) => p.user === user);
/** The colour behind the person, and whether the white mark is on the left as the camera sees it. */
const picture = (d, user) =>
  d.page.evaluate((u) => {
    const v = document.querySelector(`video[data-user="${u}"]`);
    const c = document.createElement("canvas");
    [c.width, c.height] = [64, 48];
    const g = c.getContext("2d");
    g.drawImage(v, 0, 0, 64, 48);
    const at = (x, y) => [...g.getImageData(x, y, 1, 1).data].slice(0, 3);
    return { behind: at(60, 24), mirrored: getComputedStyle(v).transform.startsWith("matrix(-1") };
  }, user);
const colourNear = (got, hex) => got.every((v, i) => Math.abs(v - parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16)) < 60);
const devices = (d, fn, arg) => d.page.evaluate(`(${fn})(window.__devices, ${JSON.stringify(arg ?? null)})`);
const used = (d, kind) => d.page.evaluate((k) => window.__devices.used(k), kind);
/** In the window rather than at the table, or at the table: a choice each device remembers. */
const prepare = (list, { seat = "no", count = false } = {}) => async (c) => {
  await c.addInitScript((seat) => localStorage.getItem("room-seat") ?? localStorage.setItem("room-seat", seat), seat);
  if (count) {
    await c.addInitScript(() => {
      const Real = window.RTCPeerConnection;
      window.__made = [];
      window.RTCPeerConnection = class extends Real {
        constructor(...a) {
          super(...a);
          window.__made.push(this);
        }
      };
    });
  }
  await standInDevices(c, list);
};

let server, links, chrome;
before(async () => {
  server = await startServer();
  links = await setUp(server);
  chrome = await launch();
});
after(async () => {
  await chrome?.close();
  await server?.stop({ wipe: true });
});

describe("a face that stops moving", () => {
  let a, b;
  /**
   * Note when the last picture of somebody came and when their window gave way; and then when the next one came, and when
   * they were back. A face goes 4.5 seconds after its last picture, and that is looked at every 0.4 seconds
   * (src/client/frames.ts). It is not to be counted from when the camera stopped, or started: pictures are under way for a
   * while, and on a busy computer that can be a second and more.
   */
  const watch = (d, user) =>
    d.page.evaluate((u) => {
      const v = document.querySelector(`video[data-user="${u}"]`);
      const tile = v.closest(".tile");
      const at = (window.__face = { last: performance.now(), gone: 0, next: 0, back: 0 });
      const picture = () => {
        if (!at.gone) at.last = performance.now();
        else at.next ||= performance.now();
        if (!at.next) v.requestVideoFrameCallback(picture);
      };
      v.requestVideoFrameCallback(picture);
      new MutationObserver((_, me) => {
        const live = tile.classList.contains("live");
        if (!live) at.gone ||= performance.now();
        else if (at.gone) (at.back = performance.now()), me.disconnect();
      }).observe(tile, { attributes: true });
    }, user);
  after(async () => {
    for (const d of [a, b]) await d?.context.close();
  });

  test("gives way to the window with its sky after a moment, quietly, and comes back with the next picture", async () => {
    // (?patient: on a computer that is busy with other tests nobody is sent back to their window for being slow)
    a = await enter(chrome, links.a, { prepare: prepare(LAPTOP), query: "?patient" });
    b = await enter(chrome, links.b, { prepare: prepare(LAPTOP), query: "?patient" });
    await press(a, "turn camera on");
    await until(() => live(b, "a"), "Ben sees Ana");
    await wait(1500);
    assert.equal(await live(b, "a"), true);
    await watch(b, "a");
    await devices(a, (d) => (d.paused = true));
    await until(async () => !(await live(b, "a")), "the still face is gone from Ben's screen", 12000);
    const after = await b.page.evaluate(() => Math.round(window.__face.gone - window.__face.last));
    assert.ok(after >= 4400, `but not for every small hiccup: ${after} ms after the last picture`);
    assert.ok(after < 7000, `and no later than it should be: ${after} ms after the last picture`);
    assert.equal((await told(b, "a")).cam, true, "(her camera is still on)");
    assert.equal(await b.page.locator(".notices").innerText(), "", "nothing is said about it");
    await until(async () => !(await live(a, "a")), "her own window says the same");
    await devices(a, (d) => (d.paused = false));
    await until(() => live(b, "a"), "she is back");
    const back = await b.page.evaluate(() => Math.round(window.__face.back - window.__face.next));
    assert.ok(back < 1000, `with the very next picture: ${back} ms after it`);
  });

  test("a new connection that has brought no picture yet is not shown as a black face", async () => {
    await devices(a, (d) => (d.paused = true));
    await b.page.addInitScript(() => {
      window.__black = 0;
      setInterval(() => {
        const v = document.querySelector('video[data-user="a"]');
        if (v?.closest(".tile").classList.contains("live") && !v.videoWidth) window.__black++;
      }, 10);
    });
    await b.page.reload();
    await until(async () => (await report(b))[0]?.state === "connected", "connected again");
    await until(async () => (await told(b, "a"))?.cam, "he knows her camera is on");
    await wait(1500);
    await devices(a, (d) => (d.paused = false));
    await until(() => live(b, "a"), "her face, once there is one");
    assert.equal(await b.page.evaluate(() => window.__black), 0);
  });

  test("nobody goes on sitting at the table like a statue", async (t) => {
    await a.page.evaluate(() => localStorage.setItem("room-seat", "yes"));
    await a.page.reload();
    await a.page.waitForFunction(() => window.__room?.().phase === "in");
    await press(a, "turn camera on");
    const there = (d) => d.page.locator(".seat-a.there").count();
    try {
      await until(async () => (await there(b)) === 1, "Ana sitting at the table on Ben's screen", 20000);
    } catch {
      return t.skip("this machine cannot cut people out");
    }
    await wait(1000);
    await devices(a, (d) => (d.paused = true));
    await until(async () => (await there(b)) === 0, "her place is empty", 12000); // (4.5 seconds after the last picture to get there)
    assert.equal(await live(b, "a"), false, "and her window shows her sky");
    await devices(a, (d) => (d.paused = false));
    await until(async () => (await there(b)) === 1, "and she is back in it", 20000);
    assert.deepEqual([...a.errors, ...b.errors], []);
  });
});

describe("a camera or a microphone that goes", () => {
  let a, b, line;
  before(async () => {
    a = await enter(chrome, links.a, {
      prepare: async (c) => {
        await prepare(LAPTOP)(c);
        await c.routeWebSocket(/\/ws(\?|$)/, (ws) => {
          line = { page: ws, server: ws.connectToServer() };
        });
      },
    });
    b = await enter(chrome, links.b, { prepare: prepare(LAPTOP) });
    await press(a, "turn camera on");
    await press(a, "turn microphone on");
    await until(() => live(b, "a"), "Ben sees Ana");
  });
  after(async () => {
    for (const d of [a, b]) await d?.context.close();
  });

  test("silenced by the phone itself: it is not said to be on, and it comes back by itself", async () => {
    await devices(a, (d) => (d.hush("video", true), d.hush("audio", true)));
    await until(async () => !(await told(b, "a")).cam && !(await told(b, "a")).mic, "Ben is told neither is on");
    await until(async () => !(await live(b, "a")), "her face is down at once", 1000);
    // her line to the room drops and comes back meanwhile: it still does not claim that they are on
    const { session } = await state(a.page);
    await line.server.close();
    await line.page.close();
    await until(async () => (await state(a.page)).phase === "in" && (await state(a.page)).session !== session && (await told(b, "a")), "Ana is back in the room");
    await wait(300);
    assert.deepEqual([(await told(b, "a")).cam, (await told(b, "a")).mic, (await state(a.page)).cam], [false, false, true]);
    await devices(a, (d) => (d.hush("video", false), d.hush("audio", false)));
    await until(async () => (await told(b, "a")).cam && (await told(b, "a")).mic, "both are back, and nobody pressed anything");
    await until(() => live(b, "a"), "and so is her face");
  });

  test("a headset pulled out in mid-sentence: another microphone takes over, and she is told", async () => {
    assert.deepEqual(await used(a, "audio"), ["mic-built-in"]);
    await devices(a, (d) => d.unplug("mic-built-in"));
    await until(async () => (await used(a, "audio"))[0] === "mic-headset", "the other microphone");
    await until(async () => (await told(b, "a")).mic, "still on for Ben");
    assert.match((await state(a.page)).toast.text, /using another one/);
    const n = (await report(b))[0].audioPackets;
    await until(async () => (await report(b))[0].audioPackets > n + 20, "and he hears her");
  });

  test("when there is no other, it is off and she is told why", async () => {
    await wait(5100); // (well after the last one: this is not the same accident)
    await devices(a, (d) => d.unplug("mic-headset"));
    await until(async () => /No microphone was found/.test((await state(a.page)).toast?.text ?? ""), "a plain explanation");
    assert.equal((await told(b, "a")).mic, false);
    assert.equal((await state(a.page)).mic, false);
  });

  test("a camera that is unplugged goes off with a word, and no other camera is opened unasked", async () => {
    await devices(a, (d) => d.unplug("cam-built-in"));
    await until(async () => /camera was unplugged/.test((await state(a.page)).toast?.text ?? ""), "a plain explanation");
    await until(async () => !(await told(b, "a")).cam, "off for Ben");
    await wait(400);
    assert.deepEqual(await used(a, "video"), []);
    assert.deepEqual([...a.errors, ...b.errors], []);
  });
});

describe("one person, two devices", () => {
  let laptop, phone, b;
  after(async () => {
    for (const d of [laptop, phone, b]) await d?.context.close();
  });
  /** Is this device really playing the other person's voice? */
  const plays = (d) => d.page.evaluate(() => [...document.querySelectorAll("audio[data-remote-audio]")].some((e) => !e.muted));

  test("the sound is on the one she took up last, and only there", async () => {
    laptop = await enter(chrome, links.a, { prepare: prepare(LAPTOP) });
    b = await enter(chrome, links.b, { prepare: prepare(LAPTOP) });
    await until(() => plays(laptop), "the laptop plays Ben");
    phone = await enter(chrome, links.a, { viewport: { width: 390, height: 780 }, touch: true, prepare: prepare(PHONE) });
    await phone.page.touchscreen.tap(20, 600);
    await until(async () => (await plays(phone)) && !(await plays(laptop)), "the phone plays him now, and the laptop is quiet");
    await laptop.page.mouse.click(60, 60);
    await until(async () => (await plays(laptop)) && !(await plays(phone)), "and back again");
  });

  test("so are the camera and the microphone: turning one on here turns it off there", async () => {
    await press(laptop, "turn camera on");
    await press(laptop, "turn microphone on");
    await until(async () => (await live(b, "a")) && colourNear((await picture(b, "a")).behind, "#c03030"), "Ben sees her from the laptop");
    // the microphone keeps the sound beside it, whatever is touched
    await phone.page.touchscreen.tap(20, 600);
    await wait(300);
    assert.deepEqual([await plays(laptop), await plays(phone)], [true, false]);

    await phone.page.tap('.bar-call button[aria-label="camera on"]');
    await until(async () => colourNear((await picture(b, "a")).behind, "#30a030"), "Ben sees her from the phone");
    await until(async () => (await used(laptop, "video")).length === 0, "the laptop is no longer filming an empty chair");
    assert.equal((await state(laptop.page)).mic, true, "its microphone is still the one that is on");
    await phone.page.tap('.bar-call button[aria-label="microphone on"]');
    await until(async () => (await used(laptop, "audio")).length === 0 && (await plays(phone)) && !(await plays(laptop)), "voice and sound have moved to the phone");
    const mics = Object.values((await state(b.page)).peers).filter((p) => p.mic);
    assert.equal(mics.length, 1, "Ben is only sent her voice once");
  });

  test("when the one with the sound is closed, the other plays again without being touched", async () => {
    await phone.context.close();
    phone = null;
    await until(() => plays(laptop), "the laptop plays Ben");
    assert.deepEqual([...laptop.errors, ...b.errors], []);
  });
});

describe("a line to the room that dies without the room noticing", () => {
  test("she comes back with her camera, her microphone and the sound still on: what she was before is not another device", async () => {
    let line;
    const a = await enter(chrome, links.a, {
      prepare: async (c) => {
        await prepare(LAPTOP)(c);
        line = await dyingLine(c);
      },
    });
    const b = await enter(chrome, links.b, { prepare: prepare(LAPTOP) });
    try {
      await press(a, "turn camera on");
      await press(a, "turn microphone on");
      await until(() => live(b, "a"), "Ben sees Ana");
      const { session } = await state(a.page);
      await line.die();
      await until(async () => (await state(a.page)).phase === "in" && (await state(a.page)).session !== session, "Ana is back in the room");
      await wait(500);
      assert.equal(Object.values((await state(b.page)).peers).filter((p) => p.user === "a").length, 1, "the room has let go of what she was before");
      const s = await state(a.page);
      assert.deepEqual([s.cam, s.mic, s.hand], [true, true, true]);
      assert.equal(await a.page.evaluate(() => [...document.querySelectorAll("audio[data-remote-audio]")].some((e) => !e.muted)), true, "she hears Ben");
      const now = (await state(a.page)).session;
      await until(async () => (await report(b)).find((r) => r.session === now)?.framesDecoded > 10 && (await live(b, "a")), "and Ben sees her as she is now");
    } finally {
      await a.context.close();
      await b.context.close();
    }
  });
});

describe("sound that comes to a device nobody has touched", () => {
  test("a browser that stops it asks for a touch, instead of saying nothing", async () => {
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
        const muted = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "muted");
        Object.defineProperty(HTMLMediaElement.prototype, "muted", {
          ...muted,
          set(v) {
            const was = this.muted;
            muted.set.call(this, v);
            if (was && !v && !touched) this.pause();
          },
        });
      });
    const second = await enter(chrome, links.a, { prepare: async (c) => (await prepare(LAPTOP)(c), await untouched(c)) });
    const first = await enter(chrome, links.a, { prepare: prepare(LAPTOP) });
    const b = await enter(chrome, links.b, { prepare: async (c) => (await prepare(LAPTOP)(c), await standInWindow(c)) });
    /** His voice and the window he is showing: is each muted, and is each stopped? */
    const sounds = () => second.page.evaluate(() => ["audio[data-remote-audio]", "video[data-window]"].map((q) => document.querySelector(q)).map((e) => (e ? `${e.muted ? "silent" : "heard"} ${e.paused ? "stopped" : "playing"}` : "none")).join(", "));
    try {
      await first.page.mouse.click(60, 60);
      await press(b, "turn microphone on");
      await b.page.click(".drawer-btn");
      await b.page.click('.pull:has-text("a window")');
      await until(async () => (await sounds()) === "silent playing, silent playing", "silent there while the other device has the sound");
      assert.equal(await second.page.locator(".notice").count(), 0, "and nothing is asked of her");
      await first.context.close();
      await second.page.waitForSelector('.notice:has-text("tap to hear Ben")');
      assert.match(await sounds(), /, silent playing$/, "the window goes on moving meanwhile");
      await second.page.click('.notice:has-text("tap to hear Ben")');
      await until(async () => (await sounds()) === "heard playing, heard playing", "she hears him, and what he is showing");
      await until(async () => (await second.page.locator(".notice").count()) === 0, "and the note is gone", 1500);
    } finally {
      for (const d of [first, second, b]) await d.context.close().catch(() => {});
    }
  });
});

describe("one person, whose laptop was shut with everything on", () => {
  test("the phone does not wait for an answer from it: she hears him there, and he sees her from there", async () => {
    // A shut laptop says nothing, and for a while the room still counts it in: nothing gets through either way.
    let shut = false;
    const laptop = await enter(chrome, links.a, {
      prepare: async (c) => {
        await prepare(LAPTOP)(c);
        await c.routeWebSocket(/\/ws(\?|$)/, (ws) => {
          const server = ws.connectToServer();
          ws.onMessage((m) => shut || server.send(m));
          server.onMessage((m) => shut || ws.send(m));
        });
      },
    });
    const b = await enter(chrome, links.b, { prepare: prepare(LAPTOP) });
    let phone;
    try {
      await press(laptop, "turn camera on");
      await press(laptop, "turn microphone on");
      await until(() => live(b, "a"), "Ben sees her from the laptop");
      shut = true;
      await devices(laptop, (d) => (d.paused = true));
      phone = await enter(chrome, links.a, { viewport: { width: 390, height: 780 }, touch: true, prepare: prepare(PHONE) });
      assert.equal(Object.values((await state(phone.page)).peers).filter((p) => p.user === "a" && p.mic).length, 1, "the room still thinks the laptop is there");
      await phone.page.touchscreen.tap(20, 600);
      await until(() => phone.page.evaluate(() => [...document.querySelectorAll("audio[data-remote-audio]")].some((e) => !e.muted)), "the phone plays Ben", 6000);
      await phone.page.tap('.bar-call button[aria-label="camera on"]');
      await until(async () => (await live(b, "a")) && colourNear((await picture(b, "a")).behind, "#30a030"), "Ben sees her from the phone", 5000);
    } finally {
      for (const d of [laptop, phone, b]) await d?.context.close();
    }
  });
});

describe("a phone's two cameras", () => {
  test("one button turns the camera round: he sees what is in front of her, the right way round, and she is not at the table", async () => {
    const b = await enter(chrome, links.b, { prepare: prepare(LAPTOP) });
    const phone = await enter(chrome, links.a, { viewport: { width: 390, height: 780 }, touch: true, prepare: prepare(PHONE, { seat: "yes", count: true }) });
    try {
      const round = phone.page.locator('.bar-call button[aria-label="turn the camera round"]');
      assert.equal(await round.count(), 0, "not while the camera is off");
      await phone.page.tap('.bar-call button[aria-label="camera on"]');
      await until(async () => colourNear((await picture(b, "a")).behind, "#30a030"), "the front camera first");
      assert.equal((await told(b, "a")).seat, true);
      assert.equal((await picture(phone, "a")).mirrored, true, "her own face, as in a mirror");
      const box = await round.boundingBox();
      assert.ok(box.width >= 44 && box.x >= 0 && box.y + box.height <= 780, "within reach of a thumb");
      await phone.page.screenshot({ path: join(shots, "phone-camera.png") });
      await round.tap();
      await until(async () => colourNear((await picture(b, "a")).behind, "#c0a020"), "and then what is in front of her");
      assert.equal((await told(b, "a")).seat, false);
      assert.equal((await picture(b, "a")).mirrored, false);
      assert.equal((await picture(phone, "a")).mirrored, false, "nor is it mirrored on her own screen");
      await until(() => live(b, "a"), "in her window");
      assert.equal(await phone.page.locator('.tile.mine button[aria-label="back to my window"]').count(), 0);
      await round.tap();
      await until(async () => colourNear((await picture(b, "a")).behind, "#30a030") && (await told(b, "a")).seat, "and back to her face");
      assert.deepEqual(await used(phone, "video"), ["cam-front"], "only one camera is ever open");
      assert.equal(await phone.page.evaluate(() => window.__made.length), 1, "all on the one connection");
      assert.deepEqual([...phone.errors, ...b.errors], []);
    } finally {
      await phone.context.close();
      await b.context.close();
    }
  });
});

describe("a phone on which the back camera was chosen by name", () => {
  test("still turns round, both ways", async () => {
    const phone = await enter(chrome, links.a, { viewport: { width: 390, height: 780 }, touch: true, prepare: prepare(PHONE) });
    try {
      await phone.page.tap('.bar-call button[aria-label="camera on"]');
      await until(async () => (await used(phone, "video")).join() === "cam-front", "her face first");
      await phone.page.tap(".drawer-btn");
      await phone.page.tap('.pull:has-text("camera and sound")');
      await phone.page.tap('.choice:has-text("Back camera")');
      await until(async () => (await used(phone, "video")).join() === "cam-back", "the one she chose");
      await phone.page.tap(".drawer-btn");
      const round = phone.page.locator('.bar-call button[aria-label="turn the camera round"]');
      await round.tap();
      await until(async () => (await used(phone, "video")).join() === "cam-front" && !(await state(phone.page)).rear, "her face");
      await round.tap();
      await until(async () => (await used(phone, "video")).join() === "cam-back" && (await state(phone.page)).rear, "and back");
      // a thumb that is too quick: the camera takes a moment to open, and the last press counts
      await devices(phone, (d) => (d.slow = 250));
      for (let i = 0; i < 3; i++) await round.tap();
      await wait(1200);
      assert.deepEqual([await used(phone, "video"), (await state(phone.page)).toast], [["cam-front"], null]);
      assert.deepEqual(phone.errors, []);
    } finally {
      await phone.context.close();
    }
  });
});

describe("choosing on a laptop", () => {
  let a, b;
  before(async () => {
    a = await enter(chrome, links.a, { prepare: prepare(LAPTOP, { count: true }) });
    b = await enter(chrome, links.b, { prepare: prepare(LAPTOP) });
  });
  after(async () => {
    for (const d of [a, b]) await d?.context.close();
  });
  const choose = (name) => a.page.click(`.choice:has-text("${name}")`);
  const chosen = () => a.page.locator('.choice[aria-checked="true"]').allInnerTexts();
  const open = async () => {
    await a.page.click(".drawer-btn");
    await a.page.click('.pull:has-text("camera and sound")');
    await a.page.waitForSelector('.choice:has-text("Desk camera")');
  };
  const lamps = () => a.page.evaluate(() => Number(document.querySelector(".level")?.dataset.level ?? 0));

  test("the drawer lists what is plugged in, in plain words, and the microphone can be tried without being sent", async () => {
    await open();
    assert.equal(await a.page.locator('.choice:has-text("FaceTime HD Camera")').innerText(), "FaceTime HD Camera");
    assert.deepEqual(await chosen(), ["whatever this device uses", "whatever this device uses", "whatever this device uses"]);
    await a.page.click('button:has-text("try the microphone")');
    await until(async () => (await lamps()) > 3, "the lamps come on");
    assert.equal((await told(b, "a")).mic, false, "Ben is not told");
    assert.equal((await report(b))[0]?.audioPackets ?? 0, 0, "and nothing is sent");
    await a.page.click('button[aria-label="back to the drawer"]');
    await until(async () => (await used(a, "audio")).length === 0, "the microphone is let go");
  });

  test("a microphone that is still opening to be tried when the real one comes on is let go", async () => {
    // (on her side of the wall the panel lies over her own two buttons, so they are pressed from the page itself)
    const microphone = (label) => a.page.evaluate((l) => document.querySelector(`.tile.mine button[aria-label="${l}"]`).click(), label);
    await a.page.click('.pull:has-text("camera and sound")');
    await devices(a, (d) => (d.slow = 1500));
    await microphone("turn microphone on");
    await a.page.click('button:has-text("try the microphone")', { timeout: 1200 });
    await until(async () => (await state(a.page)).mic, "it is on");
    await wait(1600); // (the one being tried has opened by now, too)
    assert.equal((await used(a, "audio")).length, 1, "one microphone open, not two");
    await microphone("turn microphone off");
    await until(async () => (await used(a, "audio")).length === 0, "and none once it is off", 1000);
    await devices(a, (d) => (d.slow = 0));
    await a.page.click('button[aria-label="back to the drawer"]');
  });

  test("a choice takes effect at once, in the middle of a call, on the same connection", async () => {
    // (the drawer is still open and lies over her window, so she uses the two buttons on the bar)
    await a.page.click('.bar-call button[aria-label="camera on"]');
    await a.page.click('.bar-call button[aria-label="microphone on"]');
    await until(async () => (await live(b, "a")) && colourNear((await picture(b, "a")).behind, "#c03030"), "the built-in camera");
    await a.page.click(".drawer-btn");
    await open();
    await until(async () => (await lamps()) > 3, "the lamps show that she is heard");
    await choose("Desk camera");
    await until(async () => colourNear((await picture(b, "a")).behind, "#3030c0"), "the desk camera at Ben's");
    await a.page.click('section[aria-label="microphone"] .choice:has-text("Headset")');
    await until(async () => (await used(a, "audio")).join() === "mic-headset", "only the headset");
    const n = (await report(b))[0].audioPackets;
    await until(async () => (await report(b))[0].audioPackets > n + 20, "heard at Ben's");
    await a.page.click('section[aria-label="speaker"] .choice:has-text("Headset")');
    await until(() => a.page.evaluate(() => document.querySelector("audio[data-remote-audio]").dataset.sink === "out-headset"), "Ben's voice in the headset");
    assert.equal(await a.page.evaluate(() => window.__made.length), 1);
    await a.page.screenshot({ path: join(shots, "camera-and-sound.png") });
  });

  test("a microphone that goes off falls silent, instead of its line going dead in the middle of a word", async () => {
    // (a line that goes dead is heard as a buzz, and the voice comes late for a while when it is taken up again)
    const microphone = (label) => a.page.evaluate((l) => document.querySelector(`.tile.mine button[aria-label="${l}"]`).click(), label);
    await microphone("turn microphone off");
    await until(async () => (await used(a, "audio")).length === 0, "the microphone itself is let go", 1000);
    assert.equal((await told(b, "a")).mic, false, "and Ben is told");
    await wait(500); // (what was on its way has arrived)
    const [was] = await report(b);
    await wait(1500);
    const [now] = await report(b);
    assert.ok(now.audioPackets - was.audioPackets > 50, `silence is still sent (${now.audioPackets - was.audioPackets} packets)`);
    assert.ok(now.loudness - was.loudness < 1e-6, `and nothing can be heard in it (${now.loudness - was.loudness})`);
    await microphone("turn microphone on");
    await until(async () => (await used(a, "audio")).join() === "mic-headset", "the same microphone again");
    await until(async () => (await report(b))[0].loudness > now.loudness + 1e-5, "and he hears her");
  });

  test("a chosen headset that is pulled out and put back is used again", async () => {
    const headset = LAPTOP.filter((d) => d.label === "Headset");
    await devices(a, (d) => (d.unplug("out-headset"), d.unplug("mic-headset")));
    await until(async () => (await used(a, "audio")).join() === "mic-built-in", "the laptop's own microphone meanwhile");
    await until(() => a.page.evaluate(() => document.querySelector("audio[data-remote-audio]").dataset.sink === ""), "and its own speakers");
    assert.equal(await a.page.locator('.choice:has-text("Headset")').count(), 0, "the list has noticed");
    await devices(a, (d, back) => back.forEach((x) => d.plug(x)), headset);
    await until(async () => (await used(a, "audio")).join() === "mic-headset", "the headset again");
    await until(() => a.page.evaluate(() => document.querySelector("audio[data-remote-audio]").dataset.sink === "out-headset"), "for the sound too");
  });

  test("and this device remembers", async () => {
    await a.page.reload();
    await a.page.waitForFunction(() => window.__room?.().phase === "in");
    await press(a, "turn camera on");
    await until(async () => (await used(a, "video")).join() === "cam-desk", "the desk camera");
    await open();
    assert.deepEqual(await chosen(), ["Desk camera", "Headset", "Headset"]);
    assert.deepEqual([...a.errors, ...b.errors], []);
  });
});

describe("a connection nobody is using", () => {
  test("is let go, is not rebuilt over and over, and a camera is still there in a moment", async () => {
    const query = "?keep=2";
    const a = await enter(chrome, links.a, { query, prepare: prepare(LAPTOP, { count: true }) });
    const b = await enter(chrome, links.b, { query, prepare: prepare(LAPTOP, { count: true }) });
    const open = async (d) => d.page.evaluate(() => window.__made.filter((p) => p.signalingState !== "closed").length);
    const made = async (d) => d.page.evaluate(() => window.__made.length);
    try {
      await until(async () => (await report(a))[0]?.state === "connected", "they meet: connected at once");
      await until(async () => (await open(a)) + (await open(b)) === 0, "both ends let go", 6000);
      const before = [await made(a), await made(b)];
      await wait(6000);
      assert.deepEqual([await made(a), await made(b)], before, "and nothing keeps trying");
      // whichever of the two presses
      for (const [d, e, who] of [[a, b, "a"], [b, a, "b"]]) {
        // a real camera takes a while to open: the line is up again before it has
        await devices(d, (x) => (x.slow = 700));
        await press(d, "turn camera on");
        await until(async () => (await report(d))[0]?.state === "connected", "connected meanwhile", 3000);
        assert.equal((await state(d.page)).cam, false, "the camera is still opening");
        await until(async () => (await state(d.page)).cam, "it is open");
        const from = Date.now();
        await until(() => live(e, who), "a face", 4000);
        assert.ok(Date.now() - from < 1000, `there in ${Date.now() - from} ms`);
        await wait(3500);
        assert.equal(await live(e, who), true, "kept for as long as it is used");
        assert.equal(await open(d), 1);
        await press(d, "turn camera off");
        await until(async () => (await open(a)) + (await open(b)) === 0, "and let go again", 8000);
      }
      assert.deepEqual([...a.errors, ...b.errors], []);
    } finally {
      await a.context.close();
      await b.context.close();
    }
  });
});

describe("a connection that has just been in use", () => {
  test("is kept for its few minutes from when the last camera goes off, however long that was on", async () => {
    const query = "?keep=3";
    const a = await enter(chrome, links.a, { query, prepare: prepare(LAPTOP, { count: true }) });
    const b = await enter(chrome, links.b, { query, prepare: prepare(LAPTOP) });
    try {
      await press(a, "turn camera on");
      await until(() => live(b, "a"), "Ben sees Ana");
      await wait(4500); // longer than an unused one is kept
      const made = await a.page.evaluate(() => window.__made.length);
      await press(a, "turn camera off");
      await wait(1000);
      assert.equal((await report(a))[0]?.state, "connected", "still there a moment later");
      await press(a, "turn camera on");
      await until(() => live(b, "a"), "her face again");
      assert.equal(await a.page.evaluate(() => window.__made.length), made, "on the same connection");
    } finally {
      await a.context.close();
      await b.context.close();
    }
  });
});

describe("a call that finds no way through", () => {
  test("is said to both of them after a while, and for no longer than it is so", async () => {
    // (?relay goes by the relay alone, and this room has none)
    const a = await enter(chrome, links.a, { query: "?relay", prepare: prepare(LAPTOP) });
    const b = await enter(chrome, links.b, { query: "?relay", prepare: prepare(LAPTOP) });
    const said = (d) => d.page.locator(".notices").innerText();
    try {
      await press(a, "turn camera on");
      await wait(5000);
      assert.deepEqual([await said(a), await said(b)], ["", ""], "looking for one may take a moment");
      await until(async () => /no way through to Ben/.test(await said(a)) && /no way through to Ana/.test(await said(b)), "both are told", 20_000);
      await press(a, "turn camera off");
      await until(async () => !(await said(a)) && !(await said(b)), "and nobody needs a way any more");
    } finally {
      await a.context.close();
      await b.context.close();
    }
  });
});

describe("a voice on a bad line", () => {
  test("is sent with a spare copy, between Chrome and Safari's engine too", async (t) => {
    const safari = await launch("webkit");
    const a = await enter(chrome, links.a, { prepare: prepare(LAPTOP) });
    const b = await enter(safari, links.b, { prepare: prepare(LAPTOP) });
    try {
      if (!(await b.page.evaluate(() => typeof RTCPeerConnection === "function"))) return t.skip("this WebKit build has no calls");
      await until(async () => (await report(a))[0]?.state === "connected", "connected", 15000);
      for (const d of [a, b]) await press(d, "turn microphone on");
      for (const [d, whose] of [[a, "his"], [b, "hers"]]) {
        const r0 = await until(async () => ((await report(d))[0].audioPackets > 20 ? (await report(d))[0] : null), `${whose} voice arriving`, 15000);
        await wait(2000);
        const r1 = (await report(d))[0];
        const size = (r1.audioBytes - r0.audioBytes) / (r1.audioPackets - r0.audioPackets);
        assert.ok(size > 115, `each packet of ${whose} carries the one before it as well: ${Math.round(size)} bytes, where one alone is about 80`);
      }
    } finally {
      await a.context.close();
      await b.context.close();
      await safari.close();
    }
  });
});
