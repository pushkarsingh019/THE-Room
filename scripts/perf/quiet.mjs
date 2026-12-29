// Whether this Mac has room for a measurement. Two people in the room need most of a graphics chip; when something else is
// using it, pages are dropped by it and every number is about that. The system says who had the chip for how long.
import { execFileSync } from "node:child_process";
import { cpus, loadavg } from "node:os";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** Others may have this much of the chip, in %. (The screen itself takes a little.) */
export const MUCH = 20;

/** How long everybody but this process and what it started has had the chip so far, in ms, for each of them. */
function others() {
  const parent = new Map(execFileSync("ps", ["-Ao", "pid=,ppid="], { encoding: "utf8" }).trim().split("\n").map((l) => l.trim().split(/\s+/).map(Number)));
  const own = (pid) => {
    for (let p = pid; p > 1; p = parent.get(p) ?? 0) if (p === process.pid) return true;
    return false;
  };
  const said = execFileSync("ioreg", ["-r", "-c", "IOAccelerator", "-l", "-w", "0"], { encoding: "utf8", maxBuffer: 2 ** 28 });
  const all = new Map();
  for (const one of said.split("+-o ")) {
    const pid = Number(one.match(/"IOUserClientCreator" = "pid (\d+)/)?.[1]);
    if (!pid || own(pid)) continue;
    const id = one.match(/id (0x[0-9a-f]+)/)?.[1] ?? pid;
    all.set(id, [...one.matchAll(/"accumulatedGPUTime"=(\d+)/g)].reduce((n, m) => n + Number(m[1]) / 1e6, 0));
  }
  return all;
}
/** Begins to watch the others; asked again, it says how much of the chip they have had since, in %. */
export function watch() {
  try {
    const [from, at] = [others(), performance.now()];
    return () => {
      let ms = 0;
      for (const [id, n] of others()) ms += Math.max(0, n - (from.get(id) ?? 0));
      return (100 * ms) / (performance.now() - at);
    };
  } catch {
    return () => 0; // (this computer does not say)
  }
}

/** Waits until nothing else is hard at work here: three looks in a row. False when that did not happen in `most` minutes. */
export async function quiet(most = 10) {
  // (ROOM_PERF_HURRY=1 is for trying these scripts out: it does not wait, and what is measured counts as on a busy Mac)
  if (process.env.ROOM_PERF_HURRY) return false;
  const end = Date.now() + most * 60_000;
  for (let calm = 0; ; ) {
    const had = watch();
    await wait(2000);
    calm = had() < MUCH && loadavg()[0] < cpus().length * 1.5 ? calm + 1 : 0;
    if (calm === 3) return true;
    if (Date.now() > end) return false;
  }
}
