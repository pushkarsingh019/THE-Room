// The call and watching together, in two real browsers (with a pretend camera and microphone).
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { enter, inWindow, launch, objects, setUp, startServer, state, wait } from "./helpers.mjs";

let server, links, browser, a, b;

const until = async (fn, what, ms = 8000) => {
  const start = Date.now();
  let last;
  while (Date.now() - start < ms) {
    try {
      last = await fn();
      if (last) return last;
    } catch (e) {
      last = e;
    }
    await wait(80);
  }
  assert.fail(`waited ${ms}ms for: ${what} (last: ${JSON.stringify(last)})`);
};
const report = (page) => page.evaluate(() => window.__callReport());
const face = (page, user) =>
  page.$eval(`video[data-user="${user}"]`, (v) => ({ w: v.videoWidth, t: v.currentTime, shown: getComputedStyle(v).opacity === "1", paused: v.paused }));
const press = (page, label) => page.click(`.tile.mine button[aria-label="${label}"]`);

before(async () => {
  server = await startServer();
  links = await setUp(server);
  browser = await launch();
  a = await enter(browser, links.a, { prepare: inWindow });
  b = await enter(browser, links.b, { prepare: inWindow });
});
after(async () => {
  await browser?.close();
  await server?.stop({ wipe: true });
});

describe("the call", () => {
  test("being in the room together sends nothing until someone turns a tile on", async () => {
    await until(async () => (await report(a.page))[0]?.state === "connected", "a quiet connection between the two devices");
    await wait(600);
    const r = (await report(b.page))[0];
    assert.equal(r.framesDecoded, 0);
    assert.equal((await state(a.page)).cam, false);
    assert.deepEqual(await face(b.page, "a"), { w: 0, t: 0, shown: false, paused: (await face(b.page, "a")).paused });
  });

  test("turning the camera on shows your face to the other person", async () => {
    await press(a.page, "turn camera on");
    await until(async () => (await face(a.page, "a")).w > 0, "Ana sees herself");
    const first = await until(async () => {
      const f = await face(b.page, "a");
      return f.w > 0 && f.shown ? f : null;
    }, "Ben sees Ana's picture");
    await wait(700);
    assert.ok((await face(b.page, "a")).t > first.t, "and it is moving");
    assert.ok((await report(b.page))[0].framesDecoded > 5);
    // Ben has not turned his on: Ana still sees only his initial
    assert.equal((await face(a.page, "b")).shown, false);
    assert.equal(await a.page.locator('[data-thing="tile-b"] .tile-avatar').count(), 1);
  });

  test("both faces at once, and the microphone carries sound", async () => {
    await press(b.page, "turn camera on");
    await until(async () => (await face(a.page, "b")).w > 0 && (await face(a.page, "b")).shown, "Ana sees Ben");
    const before = (await report(b.page))[0].audioPackets;
    await press(a.page, "turn microphone on");
    await until(async () => (await report(b.page))[0].audioPackets > before + 20, "sound arriving at Ben's device");
    assert.equal(await b.page.$eval("audio[data-remote-audio]", (el) => el.paused), false, "and it is playing");
    await until(async () => (await b.page.locator('[data-thing="tile-a"] .tile-name .icon').count()) >= 1, "Ben sees that Ana's microphone is on");
  });

  test("turning the camera off takes your face down straight away", async () => {
    await press(a.page, "turn camera off");
    await until(async () => !(await face(b.page, "a")).shown, "Ana's picture gone from Ben's screen");
    assert.equal(await b.page.locator('[data-thing="tile-a"] .tile-avatar').count(), 1);
    assert.equal(await a.page.evaluate(() => window.__room().local), null);
    await press(a.page, "turn camera on");
    await until(async () => (await face(b.page, "a")).shown, "and it comes back");
  });

  test("the call picks itself up again when one side reloads", async () => {
    await b.page.reload();
    await b.page.waitForFunction(() => window.__room?.().phase === "in");
    await until(async () => {
      const f = await face(b.page, "a");
      return f.w > 0 && f.shown;
    }, "Ben sees Ana again without anyone doing anything", 12000);
    // Ben's own camera is off again after a reload: nothing turns on by itself
    assert.equal((await state(b.page)).cam, false);
    await until(async () => !(await face(a.page, "b")).shown, "and Ana sees his initial");
  });
});

describe("watching together", () => {
  const LINK = "https://www.youtube.com/watch?v=aqz-KE-bpKQ";
  const inFrame = (d) => d.page.frames().find((f) => f.url().includes("/video/"));
  const player = (d) =>
    inFrame(d).evaluate(() => {
      const p = window.__player;
      return p ? { state: p.getPlayerState(), t: p.getCurrentTime(), muted: p.isMuted(), id: p.getVideoData()?.video_id } : null;
    });
  const shared = async (d) => (await objects(d.page)).find((o) => o.props.activity === "video")?.props.state;
  const paste = (page, text) =>
    page.evaluate((t) => {
      const dt = new DataTransfer();
      dt.setData("text/plain", t);
      window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    }, text);

  test("pasting a link puts the video in the middle for both, ready to play", async () => {
    await a.page.mouse.click(300, 560);
    await paste(a.page, LINK);
    const forBen = await until(async () => (await objects(b.page)).find((o) => o.props.activity === "video"), "the video on Ben's screen");
    assert.equal(forBen.props.state.videoId, "aqz-KE-bpKQ");
    assert.equal(forBen.props.state.playing, false);
    assert.ok(Math.abs(forBen.x + forBen.w / 2 - 800) < 1, "in the middle of the room");
    // the faces were not moved or resized to make room
    const tiles = (await objects(b.page)).filter((o) => o.type === "tile");
    assert.deepEqual(tiles.map((t) => [t.w, t.h]), [[340, 255], [340, 255]]);
    await until(async () => (await player(a))?.id === "aqz-KE-bpKQ" && (await player(b))?.id === "aqz-KE-bpKQ", "both players loaded", 20000);
    assert.notEqual((await player(b)).state, 1, "not playing until someone presses play");
  });

  test("one press of play starts it for both, in step", async () => {
    // Ana presses YouTube's own play button
    await a.page.frameLocator('iframe[title="Watch"]').locator("iframe").click(); // the middle of the picture

    await until(async () => (await player(a)).state === 1, "playing for Ana", 15000);
    await until(async () => (await player(b)).state === 1, "playing for Ben, who pressed nothing", 15000);
    assert.equal((await shared(b)).playing, true);
    await wait(2500);
    const [pa, pb] = [await player(a), await player(b)];
    assert.ok(Math.abs(pa.t - pb.t) < 1.5, `in step: ${pa.t.toFixed(2)} vs ${pb.t.toFixed(2)}`);
    assert.equal(pb.muted, false, "with sound, because Ben has already touched the page");
  });

  test("the two players do not argue: left alone, nothing is announced", async () => {
    const before = (await shared(a)).at;
    await wait(6000);
    assert.equal((await shared(a)).at, before, "no announcements while simply playing");
    assert.equal((await shared(b)).at, before);
    const [pa, pb] = [await player(a), await player(b)];
    assert.ok(pa.state === 1 && pb.state === 1);
    assert.ok(Math.abs(pa.t - pb.t) < 1.5, `still in step: ${pa.t.toFixed(2)} vs ${pb.t.toFixed(2)}`);
  });

  test("either can pause, and either can start it again", async () => {
    await inFrame(b).evaluate(() => window.__player.pauseVideo()); // what YouTube's pause button does
    await until(async () => (await player(a)).state === 2, "paused for Ana too");
    assert.equal((await shared(a)).playing, false);
    // the lights come back up for both while it is paused
    await until(async () => (await a.page.locator(".room.cinema").count()) + (await b.page.locator(".room.cinema").count()) === 0, "lights up on both screens");
    assert.equal((await shared(a)).by, "b");
    const [pa, pb] = [await player(a), await player(b)];
    assert.ok(Math.abs(pa.t - pb.t) < 1.5, `stopped at the same moment: ${pa.t.toFixed(2)} vs ${pb.t.toFixed(2)}`);
    await inFrame(a).evaluate(() => window.__player.playVideo());
    await until(async () => (await player(b)).state === 1, "playing again for Ben");
    // and go down again for both when it plays
    await until(async () => (await a.page.locator(".room.cinema").count()) + (await b.page.locator(".room.cinema").count()) === 2, "lights down on both screens");
  });

  test("two skips, one straight after the other, both count", async () => {
    await wait(2500); // (YouTube gives an automated browser only the first minute of a film: stay inside it)
    const from = (await player(a)).t;
    await inFrame(a).evaluate((t) => window.__player.seekTo(t, true), from + 12);
    await wait(900); // as fast as somebody pressing the arrow key again
    await inFrame(a).evaluate(() => window.__player.seekTo(window.__player.getCurrentTime() + 12, true));
    await wait(4000);
    const [pa, pb] = [await player(a), await player(b)];
    assert.ok(pa.t > from + 24, `Ana was not pulled back: from ${from.toFixed(1)} to ${pa.t.toFixed(1)}`);
    assert.ok(Math.abs(pa.t - pb.t) < 1.5, `and Ben is with her: ${pa.t.toFixed(2)} vs ${pb.t.toFixed(2)}`);
  });

  test("skipping ahead on one skips the other", async () => {
    await wait(2000); // past the moment where a player is still settling
    await inFrame(a).evaluate(() => window.__player.seekTo(45, true));
    await until(async () => {
      const pb = await player(b);
      return pb.t > 44 && pb.state === 1 ? pb : null;
    }, "Ben's player jumped to the same place", 12000);
    await wait(2500);
    const [pa, pb] = [await player(a), await player(b)];
    assert.ok(Math.abs(pa.t - pb.t) < 1.5, `in step after the skip: ${pa.t.toFixed(2)} vs ${pb.t.toFixed(2)}`);
    assert.ok(pa.state === 1 && pb.state === 1, "both still playing");
  });

  test("someone who walks in mid-film lands at the right moment", async () => {
    const late = await enter(browser, links.b, { viewport: { width: 1100, height: 700 }, prepare: inWindow });
    const framePlayer = () =>
      late.page
        .frames()
        .find((f) => f.url().includes("/video/"))
        ?.evaluate(() => (window.__player ? { state: window.__player.getPlayerState(), t: window.__player.getCurrentTime(), muted: window.__player.isMuted() } : null));
    // this device has not been touched, so the browser may hold back sound: either it plays, or it plays silently and offers the sound
    const got = await until(async () => {
      const p = await framePlayer();
      return p && (p.state === 1 || p.state === 3) && p.t > 44 ? p : null;
    }, "the late device playing from the shared moment", 20000);
    await wait(2000);
    const [pa, pl] = [await player(a), await framePlayer()];
    assert.ok(Math.abs(pa.t - pl.t) < 2, `in step: ${pa.t.toFixed(2)} vs ${pl.t.toFixed(2)}`);
    if (got.muted) assert.equal(await late.page.frameLocator('iframe[title="Watch"]').locator("#sound").isVisible(), true, "silent start offers the sound");
    // and walking in did not pause or move it for the person already watching
    assert.equal((await shared(a)).playing, true);
    assert.equal((await player(a)).state, 1);
    await late.context.close();
  });

  test("a new link replaces what is playing; there is still only one video in the room", async () => {
    await a.page.mouse.click(300, 560);
    await paste(a.page, "https://youtu.be/jNQXAC9IVRw?t=5");
    await until(async () => (await shared(b))?.videoId === "jNQXAC9IVRw", "the new video for Ben");
    assert.equal((await objects(b.page)).filter((o) => o.props.activity === "video").length, 1);
    assert.equal((await shared(b)).pos, 5);
    await until(async () => (await player(b))?.id === "jNQXAC9IVRw", "Ben's player loaded it", 15000);
  });

  test("no errors from the room itself", () => {
    const ours = (list) => list.filter((e) => !/youtube|ytimg|doubleclick|googlevideo|google\.com|Permissions policy|generate_204|net::ERR/i.test(e));
    assert.deepEqual(ours(a.errors), []);
    assert.deepEqual(ours(b.errors), []);
  });
});
