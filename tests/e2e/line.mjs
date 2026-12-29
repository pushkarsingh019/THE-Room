// A line between a browser and the room that can go quiet, be cut, or lose the device without a word, as real ones do.
import net from "node:net";

export async function line(port, delay = 0) {
  const conns = new Set();
  let quiet = false;
  let refuse = false;
  const srv = net.createServer((near) => {
    if (refuse) return near.destroy();
    const far = net.connect(port, "127.0.0.1");
    const c = { near, far, up: [], down: [], gone: false };
    conns.add(c);
    for (const s of [near, far]) {
      s.setNoDelay(true);
      s.on("error", () => {});
    }
    const pass = (to, d) => (delay ? setTimeout(() => to.write(d), delay) : to.write(d));
    near.on("data", (d) => (quiet ? c.up.push(d) : pass(far, d)));
    far.on("data", (d) => c.gone || (quiet ? c.down.push(d) : pass(near, d)));
    near.on("close", () => c.gone || (far.destroy(), conns.delete(c)));
    far.on("close", () => (near.destroy(), conns.delete(c)));
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  return {
    port: srv.address().port,
    /** what is sent waits, both ways, and nobody is told */
    hush: () => void (quiet = true),
    /** and now it all arrives */
    resume() {
      quiet = refuse = false;
      for (const c of conns) {
        for (const d of c.up.splice(0)) c.far.write(d);
        for (const d of c.down.splice(0)) c.near.write(d);
      }
    },
    /** the line breaks, and what was on its way is lost; no new one until `resume` */
    cut() {
      refuse = true;
      for (const c of [...conns]) (c.near.destroy(), c.far.destroy());
      conns.clear();
    },
    /** the device is gone, and the room is not told */
    vanish() {
      for (const c of conns) {
        c.gone = true;
        c.near.destroy();
      }
    },
    close() {
      srv.close();
      for (const c of conns) (c.near.destroy(), c.far.destroy());
    },
  };
}

/** The same private link, by way of a line. */
export const by = (link, l) => link.replace(/127\.0\.0\.1:\d+/, `127.0.0.1:${l.port}`);
