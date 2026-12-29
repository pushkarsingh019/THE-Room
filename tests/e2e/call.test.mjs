// The call when things are not ideal: a long call, a line that dies without saying so, a network that goes away
// and comes back, one person on two devices, a refused camera, and Safari's engine on the other end.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { enter, inWindow, launch, objects, setUp, startServer, state, wait } from "./helpers.mjs";

const SOAK = Number(process.env.E2E_SOAK ?? 40); // seconds of uninterrupted call to watch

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
    await wait(100);
  }
  assert.fail(`waited ${ms}ms for: ${what} (last: ${JSON.stringify(last)})`);
};
const report = (page) => page.evaluate(() => window.__callReport());
const face = (page, user) =>
  page.$eval(`video[data-user="${user}"]`, (v) => ({ w: v.videoWidth, t: v.currentTime, shown: getComputedStyle(v).opacity === "1" }));
const press = (page, label) => page.click(`.tile.mine button[aria-label="${label}"]`);
const paste = (page, text) =>
  page.evaluate((t) => {
    const dt = new DataTransfer();
    dt.setData("text/plain", t);
    window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }, text);
const noteWith = async (page, text) => (await objects(page)).find((o) => o.type === "note" && o.props.text === text && !o.boxed);
/** Pictures and sound are arriving on this page right now, from the other person. */
const flowing = async (page, user, what, ms = 15000) => {
  let from = null;
  await until(
    async () => {
      const f = await face(page, user);
      const r = (await report(page)).find((l) => l.state === "connected");
      if (!f.shown || !f.w || !r) return (from = null);
      if (!from) return void (from = { t: f.t, frames: r.framesDecoded, audio: r.audioPackets, session: r.session });
      return r.session === from.session && f.t > from.t + 0.5 && r.framesDecoded > from.frames + 8 && r.audioPackets > from.audio + 20;
    },
    what,
    ms,
  );
};

/** A line that can be killed without either end being told: nothing more gets through, and nothing closes. */
function killable() {
  let current = null;
  return {
    prepare: (context) =>
      context.routeWebSocket(/\/ws(\?|$)/, (ws) => {
        const line = { dead: false };
        current = line;
        const server = ws.connectToServer();
        ws.onMessage((m) => line.dead || server.send(m));
        server.onMessage((m) => line.dead || ws.send(m));
      }),
    kill: () => (current.dead = true),
  };
}

/** Stand-ins for a camera and a microphone, for a browser that has no pretend devices of its own. */
function drawnCamera(context, { refuse = false } = {}) {
  return context.addInitScript((refuse) => {
    const standIn = async (want) => {
      if (refuse) throw new DOMException("Permission denied", "NotAllowedError");
      if (want.video) {
        const c = document.createElement("canvas");
        c.width = 640;
        c.height = 480;
        const g = c.getContext("2d");
        let n = 0;
        setInterval(() => {
          g.fillStyle = `hsl(${(n += 7) % 360} 60% 60%)`;
          g.fillRect(0, 0, 640, 480);
          g.fillStyle = "#222";
          g.fillRect((n * 3) % 600, 200, 40, 80);
        }, 50);
        return c.captureStream(20);
      }
      const ac = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ac.createOscillator();
      const out = ac.createMediaStreamDestination();
      osc.connect(out);
      osc.start();
      void ac.resume();
      return out.stream;
    };
    // on the prototype: Safari's engine ignores a plain assignment on the object itself
    Object.defineProperty(MediaDevices.prototype, "getUserMedia", { value: standIn, configurable: true, writable: true });
  }, refuse);
}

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

describe("a call that goes on", () => {
  let a, b;
  before(async () => {
    a = await enter(chrome, links.a, { prepare: inWindow });
    b = await enter(chrome, links.b, { prepare: inWindow });
    for (const d of [a, b]) {
      await press(d.page, "turn camera on");
      await press(d.page, "turn microphone on");
    }
  });
  after(async () => {
    await a?.context.close();
    await b?.context.close();
  });

  test(`pictures and sound keep arriving both ways for ${SOAK} seconds, on the one connection it started with`, async () => {
    await flowing(a.page, "b", "Ana sees and hears Ben");
    await flowing(b.page, "a", "Ben sees and hears Ana");
    const read = async (d, user) => ({ ...(await report(d.page))[0], t: (await face(d.page, user)).t, links: (await report(d.page)).length });
    let was = { a: await read(a, "b"), b: await read(b, "a") };
    const first = was;
    for (let s = 5; s <= SOAK; s += 5) {
      await wait(5000);
      const now = { a: await read(a, "b"), b: await read(b, "a") };
      for (const k of ["a", "b"]) {
        assert.equal(now[k].state, "connected", `still connected at ${s}s`);
        assert.equal(now[k].links, 1);
        assert.equal(now[k].session, first[k].session, `no reconnection by ${s}s`);
        assert.ok(now[k].framesDecoded - was[k].framesDecoded > 40, `pictures kept coming up to ${s}s (${now[k].framesDecoded - was[k].framesDecoded} in 5s)`);
        assert.ok(now[k].audioPackets - was[k].audioPackets > 150, `sound kept coming up to ${s}s (${now[k].audioPackets - was[k].audioPackets} packets in 5s)`);
        assert.ok(now[k].t - was[k].t > 3.5, `the face on screen kept moving up to ${s}s`);
      }
      was = now;
    }
    assert.deepEqual([...a.errors, ...b.errors], []);
  });
});

describe("a line that fails", () => {
  let a, b, line;
  before(async () => {
    line = killable();
    a = await enter(chrome, links.a, { prepare: inWindow });
    b = await enter(chrome, links.b, { prepare: async (c) => (await inWindow(c), await line.prepare(c)) });
    for (const d of [a, b]) {
      await press(d.page, "turn camera on");
      await press(d.page, "turn microphone on");
    }
    await flowing(a.page, "b", "Ana sees and hears Ben");
    await flowing(b.page, "a", "Ben sees and hears Ana");
  });
  after(async () => {
    await a?.context.close();
    await b?.context.close();
  });

  test("dies without a word: the room notices, comes back by itself, and nothing either of them did is lost", async () => {
    const session = (await state(b.page)).session;
    line.kill();
    await b.page.mouse.click(40, 40);
    await paste(b.page, "written into a dead line"); // his page still believes it is connected
    await a.page.mouse.click(40, 40);
    await paste(a.page, "left while he was cut off");
    await wait(1500);
    assert.equal(await noteWith(a.page, "written into a dead line"), undefined, "it really did not get through");
    await until(async () => (await state(b.page)).phase === "in" && (await state(b.page)).session !== session, "Ben's page gives up on the dead line and reconnects", 40000);
    await until(() => noteWith(a.page, "written into a dead line"), "what Ben wrote reaches Ana after all");
    await until(() => noteWith(b.page, "left while he was cut off"), "what Ana left reaches Ben");
    assert.ok(await noteWith(b.page, "written into a dead line"), "and his own note is still on his wall");
    assert.equal((await objects(a.page)).filter((o) => o.props.text === "written into a dead line").length, 1, "once, not twice");
    // nobody touched anything: the call is back, both ways, with his camera and microphone still on
    assert.equal((await state(b.page)).cam, true);
    await flowing(a.page, "b", "Ana sees and hears Ben again");
    await flowing(b.page, "a", "Ben sees and hears Ana again");
  });

  test("coming back to the page finds a dead line in seconds rather than half a minute", async () => {
    const session = (await state(b.page)).session;
    line.kill();
    await b.page.evaluate(() => window.dispatchEvent(new Event("online")));
    await until(async () => (await state(b.page)).phase === "in" && (await state(b.page)).session !== session, "reconnected", 9000);
    await flowing(a.page, "b", "Ana sees and hears Ben again");
    await flowing(b.page, "a", "Ben sees and hears Ana again");
  });

  test("the network goes away for a while and comes back", async () => {
    await b.context.setOffline(true);
    await wait(1000);
    await paste(b.page, "written with no network");
    await wait(7000);
    await b.context.setOffline(false);
    await b.page.evaluate(() => window.dispatchEvent(new Event("online")));
    await until(() => noteWith(a.page, "written with no network"), "what Ben wrote offline reaches Ana", 45000);
    assert.ok(await noteWith(b.page, "written with no network"));
    await flowing(a.page, "b", "Ana sees and hears Ben again", 45000);
    await flowing(b.page, "a", "Ben sees and hears Ana again", 45000);
    const real = (e) => !/ERR_INTERNET_DISCONNECTED|WebSocket|net::ERR/i.test(e);
    assert.deepEqual([...a.errors, ...b.errors].filter(real), []);
  });
});

describe("one person on two devices", () => {
  let laptop, phone, b;
  after(async () => {
    for (const d of [laptop, phone, b]) await d?.context.close().catch(() => {});
  });

  test("Ben is connected to both of Ana's devices, they are not connected to each other, and her face follows the camera that is on", async () => {
    laptop = await enter(chrome, links.a, { prepare: inWindow });
    b = await enter(chrome, links.b, { prepare: inWindow });
    phone = await enter(chrome, links.a, { viewport: { width: 390, height: 780 }, touch: true, prepare: inWindow });
    await until(async () => (await report(b.page)).filter((l) => l.state === "connected").length === 2, "Ben connected to both");
    assert.equal((await report(laptop.page)).length, 1, "the laptop talks only to Ben");
    assert.equal((await report(phone.page)).length, 1, "the phone talks only to Ben");

    await press(laptop.page, "turn camera on");
    await until(async () => (await face(b.page, "a")).shown && (await face(b.page, "a")).w > 0, "Ben sees Ana from her laptop");
    assert.equal(await b.page.locator('video[data-user="a"]').count(), 1, "one face for one person");
    // she walks off with the phone: camera on there, laptop closed
    // on the phone the room opens closer in, so the switches are also by her thumb; on the laptop they are only on the tile
    assert.equal(await b.page.locator(".bar-call").isVisible(), false);
    const sw = await phone.page.locator('.bar-call button[aria-label="camera on"]').boundingBox();
    assert.ok(sw.width >= 44 && sw.x >= 0 && sw.x + sw.width <= 390 && sw.y + sw.height <= 780, "big enough for a thumb and on the screen");
    await phone.page.tap('.bar-call button[aria-label="camera on"]');
    await until(async () => (await state(phone.page)).cam, "the phone's camera is on");
    await laptop.context.close();
    laptop = null;
    await until(async () => (await report(b.page)).length === 1, "the laptop's connection is gone");
    const f = await until(async () => {
      const f = await face(b.page, "a");
      return f.shown && f.w > 0 ? f : null;
    }, "Ben still sees Ana, now from her phone");
    await wait(1000);
    assert.ok((await face(b.page, "a")).t !== f.t, "and the picture is moving");
    assert.deepEqual(b.errors, []);
  });
});

describe("a camera that says no", () => {
  test("the person is told why in plain words, nothing turns on, and the other person sees no change", async () => {
    const a = await enter(chrome, links.a, { prepare: (c) => drawnCamera(c, { refuse: true }) });
    const b = await enter(chrome, links.b, { prepare: inWindow });
    try {
      await press(a.page, "turn camera on");
      await until(async () => /blocking the camera/.test((await state(a.page)).toast?.text ?? ""), "a plain explanation");
      await press(a.page, "turn microphone on");
      await until(async () => /blocking the microphone/.test((await state(a.page)).toast?.text ?? ""), "and for the microphone");
      const s = await state(a.page);
      assert.deepEqual([s.cam, s.mic], [false, false]);
      assert.equal((await face(b.page, "a")).shown, false);
      assert.deepEqual(a.errors, []);
    } finally {
      await a.context.close();
      await b.context.close();
    }
  });
});

describe("Safari's engine on the other end", () => {
  let safari, a, b;
  after(async () => {
    await a?.context.close().catch(() => {});
    await safari?.close();
  });

  test("Chrome and Safari's engine see and hear each other", async (t) => {
    safari = await launch("webkit");
    a = await enter(chrome, links.a, { prepare: inWindow });
    b = await enter(safari, links.b, { prepare: async (c) => (await inWindow(c), await drawnCamera(c)) });
    if (!(await b.page.evaluate(() => typeof RTCPeerConnection === "function"))) return t.skip("this WebKit build has no calls");
    await until(async () => (await report(a.page))[0]?.state === "connected" && (await report(b.page))[0]?.state === "connected", "a connection between the two engines", 15000);
    for (const d of [a, b]) {
      await press(d.page, "turn camera on");
      await press(d.page, "turn microphone on");
    }
    await flowing(b.page, "a", "Safari's engine shows and plays what Chrome sends", 20000);
    await flowing(a.page, "b", "Chrome shows and plays what Safari's engine sends", 20000);
    // and one side going dark is seen at once by the other
    await press(b.page, "turn camera off");
    await until(async () => !(await face(a.page, "b")).shown, "his face comes down on her screen");
    const real = (e) => !/Failed to load resource|favicon/i.test(e);
    assert.deepEqual([...a.errors, ...b.errors].filter(real), []);
  });
});
