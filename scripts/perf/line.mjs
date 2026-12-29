// A line between a browser and the room that is as long as a real one: what goes in comes out later, and not faster than
// the line can carry. It counts what went through. It can be cut and mended, and it can go silent for one of the two.
import net from "node:net";

/** `rtt` is there and back, in milliseconds; `mbit` how much it carries a second toward the browser. */
export async function line(port, { rtt = 120, mbit = 25 } = {}) {
  const socks = new Set();
  const it = { down: 0, up: 0, lines: 0, refused: 0, dead: false };
  const pairs = new Set();
  let free = 0; // when the line has carried all it was given
  const server = net.createServer((near) => {
    if (it.dead) return void (it.refused++, near.destroy());
    it.lines++;
    const one = { silent: false };
    pairs.add(one);
    near.on("close", () => pairs.delete(one));
    const far = net.connect(port, "127.0.0.1");
    // (a new line costs one more journey there and back before anything can be said on it)
    const open = performance.now() + rtt;
    const pass = (from, to, count, slow) => {
      // One after the other out of one queue. (A timer for each piece would now and then let the second out first.)
      const queue = [];
      let [last, timer] = [0, null];
      const next = () => {
        timer = null;
        while (queue.length && queue[0].at <= performance.now()) {
          const { d, then } = queue.shift();
          if (d) to.destroyed || to.write(d);
          else then();
        }
        if (queue.length) timer = setTimeout(next, Math.max(0, Math.ceil(queue[0].at - performance.now())));
      };
      const put = (it) => {
        queue.push(it);
        timer ??= setTimeout(next, Math.max(0, Math.ceil(it.at - performance.now())));
      };
      from.on("data", (d) => {
        if (one.silent) return;
        it[count] += d.length;
        let at = Math.max(performance.now(), open);
        if (slow) at = free = Math.max(at, free) + (d.length * 8) / (mbit * 1000);
        last = Math.max(last, at + rtt / 2);
        put({ at: last, d });
      });
      // (the end goes the same way, after everything that was said before it)
      from.on("end", () => put({ at: last, then: () => to.end() }));
      from.on("error", () => to.destroy());
      from.on("close", () => (socks.delete(from), put({ at: last, then: () => (to.writableEnded || to.destroyed ? null : to.end()) })));
      socks.add(from);
    };
    near.setNoDelay(true);
    far.setNoDelay(true);
    pass(near, far, "up", false);
    pass(far, near, "down", true);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return Object.assign(it, {
    port: server.address().port,
    cut() {
      it.dead = true;
      for (const s of socks) s.destroy();
    },
    /** All that is open now. Made silent, nothing gets through any more and nobody is told: a laptop that changed its wifi. */
    open: () => [...pairs],
    mend: () => void (it.dead = false),
    close: () => (it.cut(), new Promise((r) => server.close(r))),
  });
}
