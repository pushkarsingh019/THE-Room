// The record player beside the voices: it is heard on the one device that has the sound, through the speaker that was
// chosen for the voices; it is lower while somebody talks, and the microphone does not send it back.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { LAPTOP, standInDevices } from "./fakedevices.mjs";
import { enter, until, wait } from "./helpers.mjs";
import { about, apart, chirp, deafChrome, down, holes, listening, loudness, music, putOn, quiet, roomWithMusic, soundFile, talking, ticks, worst } from "./pretend-music.mjs";

const ear = { prepare: listening };

let chrome;
before(async () => void (chrome = await deafChrome()));
after(() => chrome?.close());

/** Where a page may not choose the speaker for a record (as in Safari), it goes by way of an element, as the voices do. */
test("another way to the chosen speaker: refused at first, it is heard from the usual one, and after a touch from the right one", async () => {
  const room = await roomWithMusic();
  try {
    const byElement = async (context) => {
      await listening(context);
      await standInDevices(context, LAPTOP);
      await context.addInitScript(() => {
        delete AudioContext.prototype.setSinkId;
        window.__out = { may: false, sink: "", plays: null };
        const play = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function () {
          if (!(this instanceof HTMLAudioElement) || this.dataset.remoteAudio !== undefined || this.isConnected) return play.call(this);
          if (!window.__out.may) return Promise.reject(new DOMException("touch me first", "NotAllowedError"));
          window.__out.plays = this;
          return Promise.resolve();
        };
        const sink = HTMLMediaElement.prototype.setSinkId;
        HTMLMediaElement.prototype.setSinkId = function (id) {
          if (this.isConnected) return sink.call(this, id).catch(() => {});
          window.__out.sink = id;
          return Promise.resolve();
        };
      });
    };
    const b = await enter(chrome, room.links.b, { prepare: byElement });
    await b.page.evaluate(() => localStorage.setItem("room-sink", "out-headset")).catch(() => {});
    await putOn(b.page, "Marigold");
    await down(b.page);
    await b.page.click(".drawer-btn");
    await b.page.locator(".pull", { hasText: "camera and sound" }).click();
    await b.page.getByRole("radiogroup", { name: "speaker" }).getByRole("radio", { name: "Headset" }).click();
    await until(async () => (await b.page.evaluate(() => window.__out.sink)) === "out-headset", "the headset is asked for");
    await wait(2500);
    const at = Date.now();
    await wait(800);
    assert.ok((await loudness(b.page, at)).rms > 0.005, "it is not silent");
    await b.page.evaluate(() => (window.__out.may = true));
    await b.page.mouse.click(5, 5);
    await until(async () => b.page.evaluate(() => window.__out.plays?.srcObject?.active), "after a touch it goes there");
    await wait(300);
    const then = Date.now();
    await wait(800);
    assert.ok(quiet(await loudness(b.page, then)), "and to no other");
    await b.context.close();
  } finally {
    await room.server.stop({ wipe: true });
  }
});

describe("one person, two devices, and another speaker", () => {
  let room, a, desk, phone;
  const noted = async (context) => {
    await listening(context);
    await standInDevices(context, LAPTOP);
    await context.addInitScript(() => {
      window.__sinks = [];
      AudioContext.prototype.setSinkId = async (id) => void window.__sinks.push(id);
    });
  };
  before(async () => {
    room = await roomWithMusic();
    a = await enter(chrome, room.links.a, ear);
    desk = await enter(chrome, room.links.b, { prepare: noted });
    await desk.page.mouse.click(5, 5);
    await putOn(a.page, "Marigold");
    await down(desk.page);
  });
  after(async () => {
    for (const d of [a, desk, phone]) await d?.context.close();
    await room?.server.stop({ wipe: true });
  });

  test("it is heard on the device that is taken up, and only there", async () => {
    await until(async () => (await ticks(desk.page)).length >= 2, "Ben hears it on the desktop", 9000);
    phone = await enter(chrome, room.links.b, { ...ear, viewport: { width: 390, height: 844 }, touch: true });
    await wait(500);
    assert.ok((await music(desk.page)).player.here && !(await music(phone.page)).player.here, "a second device that nobody has touched is quiet");
    await phone.page.touchscreen.tap(5, 5);
    const tapped = Date.now();
    await until(async () => (await ticks(phone.page)).length >= 3, "now it is on the phone", 9000);
    const at = Date.now();
    await wait(1200);
    assert.ok(quiet(await loudness(desk.page, at)), "and not on the desktop any more");
    // (the desktop does not ask what time it is any more, and shows the same place in the song all the same)
    const [x, y] = await Promise.all([desk, phone].map((d) => d.page.evaluate(() => [window.__music().at, Date.now()])));
    assert.ok(Math.abs(x[0] - y[0] - (x[1] - y[1]) / 1000) < 0.15, `at ${x[0]} and ${y[0]}`);
    const list = await apart(a.page, phone.page);
    assert.ok(worst(list) < 40, about(list));
    assert.deepEqual(await holes(phone.page, tapped + 1500), { count: 0, all: 0 });
  });

  test("it comes out of the speaker that was chosen for the voices", async () => {
    await desk.page.mouse.click(5, 5);
    await until(async () => (await music(desk.page)).player.here, "back at the desktop");
    const back = Date.now();
    await wait(1500);
    const list = await apart(a.page, desk.page, back + 300);
    assert.ok(list.length >= 1 && worst(list) < 40, `in step at once: ${about(list)}`);
    const at = Date.now() + 1500;
    const last = (want) => until(async () => (await desk.page.evaluate(() => window.__sinks.at(-1))) === want, `the record goes to “${want}”`);
    await desk.page.click(".drawer-btn");
    await desk.page.locator(".pull", { hasText: "camera and sound" }).click();
    await desk.page.getByRole("radiogroup", { name: "speaker" }).getByRole("radio", { name: "Headset" }).click();
    await last("out-headset");
    await desk.page.evaluate(() => window.__devices.unplug("out-headset"));
    await last("");
    await wait(2500);
    assert.deepEqual(await holes(desk.page, at), { count: 0, all: 0 }, "and it plays on");
  });
});

describe("while somebody talks", () => {
  const micOn = (d) => d.page.click('.tile.mine button[aria-label="turn microphone on"]');
  /** How loud the other person's voice arrives here, as an average over a while. */
  const voice = (page, ms) =>
    page.evaluate(async (ms) => {
      const el = document.querySelector("audio[data-remote-audio]");
      const ctx = (window.__live ??= new AudioContext());
      const an = (window.__an ??= (() => {
        const an = new AnalyserNode(ctx, { fftSize: 8192 });
        new MediaStreamAudioSourceNode(ctx, { mediaStream: el.srcObject }).connect(an);
        return an;
      })());
      const x = new Float32Array(an.fftSize);
      let [sum, n] = [0, 0];
      for (const end = performance.now() + ms; performance.now() < end; ) {
        await new Promise((r) => setTimeout(r, 150));
        an.getFloatTimeDomainData(x);
        for (const v of x) sum += v * v;
        n += x.length;
      }
      return Math.sqrt(sum / n);
    }, ms);

  test("the record is lower for both, and comes back up", async () => {
    const loud = await deafChrome({ voice: soundFile(9, talking(4)) }); // four seconds of talking, five of listening
    const room = await roomWithMusic();
    try {
      const a = await enter(loud, room.links.a, ear);
      const b = await enter(chrome, room.links.b, ear);
      await putOn(b.page, "Quiet Engines");
      for (const d of [a, b]) await down(d.page);
      const full = (await music(b.page)).player.gain;
      await micOn(a);
      for (const d of [a, b]) await until(async () => (await music(d.page)).player.gain < full * 0.5, "it is lower", 12_000);
      const gain = (await music(b.page)).player.gain;
      assert.ok(gain > full * 0.2, "but not gone");
      for (const d of [a, b]) await until(async () => (await music(d.page)).player.gain === full, "and it is back", 12_000);
    } finally {
      await loud.close();
      await room.server.stop({ wipe: true });
    }
  });

  test("the microphone does not send the record back to the other person", async () => {
    // Ana's microphone hears exactly what her loudspeaker plays, as loud as it is
    const echo = await deafChrome({ voice: soundFile(2, chirp()) });
    const room = await roomWithMusic({ PRETEND_CHIRP: "1", PRETEND_TICKS: "" });
    try {
      const a = await enter(echo, room.links.a); // (her sound goes the ordinary way: that is what is being tried)
      const b = await enter(chrome, room.links.b, ear);
      await micOn(a);
      await until(async () => b.page.evaluate(() => !!document.querySelector("audio[data-remote-audio]")?.srcObject?.getAudioTracks().length), "Ben gets her sound", 9000);
      await wait(7000); // (so long that whatever takes noises out of a microphone has had its time as well)
      const before = await voice(b.page, 2000);
      await a.page.evaluate(() => localStorage.setItem("room-record-loud", "1"));
      await putOn(b.page, "Marigold");
      await down(a.page);
      await wait(9000);
      // (what does this has to find out first how the room sounds, and begins anew when the Mac has stood still for a moment)
      let less = -Infinity;
      for (let i = 0; i < 5 && less <= 12; i++) {
        less = 20 * Math.log10(before / (await voice(b.page, 3000)));
        if (process.env.SAY) console.log({ before, less });
      }
      assert.ok(before > 0.005, `without the record he hears what it hears: ${before}`);
      assert.ok(less > 12, `with it, that is taken out again: ${less.toFixed(1)} dB`);
    } finally {
      await echo.close();
      await room.server.stop({ wipe: true });
    }
  });
});
