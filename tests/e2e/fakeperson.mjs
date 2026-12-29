// A camera with one of the two stand-in people before it (made in Blender, nobody real) who can lean over, get up, go
// away and come back; and a finder of people (/cut.js) that can be made as slow as on a poor device, or break.
//   window.__me.x = 0.3        they lean over by so much of the picture (1: they have gone out of it)
//   window.__me.tall = true    the phone is held upright
//   window.__me.paused = true  no pictures come (a line that has stalled looks the same)
//   window.__finder.slow = 400 finding somebody takes so much longer, for every picture (in milliseconds)
//   window.__finder.fails = true  and now it says that the graphics chip has lost everything, whatever it is asked
// And what the screen has shown of the two of them since it was opened, from the page itself (window.__went): each time
// one of them was to be seen somewhere else, "sofa", "window" (their camera's whole picture) or "" for neither.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { root } from "./helpers.mjs";

/** `movie`: a film of somebody real to put before the camera instead (never in the repository). */
export const standInPerson = async (context, who, { movie } = {}) => {
  const picture = `data:image/jpeg;base64,${readFileSync(join(root, `tests/e2e/people/${who}.jpg`)).toString("base64")}`;
  if (movie) await context.route("**/__movie.mp4", (r) => r.fulfill({ contentType: "video/mp4", body: readFileSync(movie) }));
  await context.addInitScript(
    ([picture, movie]) => {
      if (window !== top) return;
      const me = (window.__me = { x: 0, y: 0, tall: false, paused: false });
      const img = new Image();
      img.src = picture;
      const film = document.createElement("video");
      if (movie) {
        Object.assign(film, { muted: true, loop: true, playsInline: true, src: "/__movie.mp4" });
        addEventListener("pointerdown", () => void film.play());
      }
      const open = async () => {
        await (movie ? film.play() : img.decode());
        const c = document.createElement("canvas");
        const g = c.getContext("2d", { alpha: false });
        let n = 0;
        const draw = () => {
          if (me.paused) return;
          const [w, h] = me.tall ? [720, 960] : [1280, 720];
          if (c.width !== w) [c.width, c.height] = [w, h];
          const left = (w - 1280) / 2;
          // the wall behind them: what is to be seen of it on either side, drawn out
          g.drawImage(img, 0, 0, 285, 720, left, 0, 640, h);
          g.drawImage(img, 995, 0, 285, 720, left + 640, 0, 640, h);
          if (movie) return void g.drawImage(film, me.x * w, me.y * h, w, h);
          // (they are never quite still)
          const [x, y] = [left + me.x * w + 5 * Math.sin(++n / 17), h - 720 + me.y * h + 2 * Math.cos(n / 13)];
          g.save();
          g.beginPath();
          for (const [px, py] of [[490, 12], [790, 12], [796, 395], [900, 430], [985, 530], [1012, 980], [265, 980], [300, 530], [380, 430], [484, 395]]) g.lineTo(px + x, py + y);
          g.clip();
          g.drawImage(img, x, y);
          g.restore();
        };
        draw();
        const timer = setInterval(draw, 40);
        const s = c.captureStream(25);
        const t = s.getVideoTracks()[0];
        const stop = t.stop.bind(t);
        t.stop = () => (clearInterval(timer), stop());
        return s;
      };
      Object.defineProperty(MediaDevices.prototype, "getUserMedia", { value: open, configurable: true, writable: true });

      const finder = (window.__finder = { slow: 0, fails: false });
      const Real = window.Worker;
      window.Worker = class extends Real {
        constructor(url, ...more) {
          super(url, ...more);
          if (!String(url).includes("cut.js")) return;
          let free = 0;
          Object.defineProperty(this, "onmessage", {
            set: (f) =>
              this.addEventListener("message", (e) => {
                if (finder.fails) return f({ data: { error: "the graphics chip has lost everything" } });
                // (one after another, as a slow chip would)
                free = Math.max(performance.now(), free) + (e.data.mask ? finder.slow : 0);
                finder.slow ? setTimeout(f, free - performance.now(), e) : f(e);
              }),
          });
        }
      };

      window.__went = [];
      const at = {};
      setInterval(() => {
        for (const user of ["a", "b"]) {
          const sofa = document.querySelector(`.seat-${user}.there`);
          const live = document.querySelector(`video[data-user="${user}"]`)?.closest(".tile").classList.contains("live");
          const is = sofa ? "sofa" : live ? "window" : "";
          if (is !== (at[user] ?? "")) window.__went.push({ user, to: (at[user] = is), t: Math.round(performance.now()) });
        }
      }, 25);
    },
    [picture, !!movie],
  );
};

/** What somebody's screen has shown of `user` since `from`. */
export const went = (d, user, from = 0) => d.page.evaluate(([user, from]) => window.__went.filter((w) => w.user === user && w.t >= from).map((w) => w.to), [user, from]);
/** How often they have changed between the sofa and the window. */
export const jumps = (places, was = "") => {
  let n = 0;
  for (const p of places) if (p) (n += was && p !== was ? 1 : 0), (was = p);
  return n;
};
