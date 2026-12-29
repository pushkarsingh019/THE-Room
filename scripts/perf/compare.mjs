// Did a change make the room faster? Measures two checkouts in turns, so that whatever else this Mac is doing falls on both.
//   node scripts/perf/compare.mjs --before <checkout> --after <checkout> --target update.kb [--pairs 6] [--set climb] [--out <new folder>]
//   node scripts/perf/compare.mjs --before <checkout> --after <the same>    how much the numbers move when nothing has changed
//   node scripts/perf/compare.mjs ... --only open,update                    a first look at some parts, never a KEEP
//   node scripts/perf/compare.mjs --again <folder>                          only the report, from what was measured then
// `--target` is the one number the change is for. It is written down with everything else before anything is measured
// (plan.json), and can not be another one afterwards. Both checkouts are built here, and measured with this one's scripts.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { METRICS, PARTS, SETS } from "./metrics.mjs";
import { quiet } from "./quiet.mjs";
import { decide, ENOUGH, judge, paired } from "./verdict.mjs";

const arg = (n, other) => {
  const i = process.argv.indexOf(`--${n}`);
  return i > 0 ? process.argv[i + 1] : other;
};
const read = (f) => JSON.parse(readFileSync(f, "utf8"));
const write = (f, v) => writeFileSync(f, JSON.stringify(v, null, 1));
/** What is in these files, in a few letters. */
const mark = (dir, what) => {
  const h = createHash("sha256");
  for (const f of globSync(what, { cwd: dir, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name)).sort()) h.update(f.slice(dir.length)).update(readFileSync(f));
  return h.digest("hex").slice(0, 12);
};
const source = (dir) => mark(dir, ["src/**/*", "scripts/build.ts", "package.json"]);
const ruler = () => mark(import.meta.dirname, ["*.mjs"]);

// one at a time on this Mac, whichever checkout it is started from
if (!arg("again") && !process.env.ROOM_PERF_ALONE) {
  const slot = join(homedir(), ".cache/room-tests");
  mkdirSync(slot, { recursive: true });
  const r = spawnSync("/usr/bin/lockf", ["-k", join(slot, "perf"), process.execPath, ...process.argv.slice(1)], { stdio: "inherit", env: { ...process.env, ROOM_PERF_ALONE: "1" } });
  process.exit(r.status ?? 1);
}

const folder = resolve(arg("again") ?? arg("out") ?? mkdtempSync(join(tmpdir(), "room-compare-")));
if (!arg("again")) await measure();
const plan = read(join(folder, "plan.json"));
const { sides, same, target, pairs, only } = plan;

async function measure() {
  mkdirSync(folder, { recursive: true });
  if (readdirSync(folder).length) throw new Error(`something is in there already: ${folder}`);
  const sides = { before: realpathSync(resolve(arg("before", "."))), after: realpathSync(resolve(arg("after", "."))) };
  const same = sides.before === sides.after;
  const [target, set, only, pairs] = [arg("target"), arg("set", "climb"), arg("only"), Number(arg("pairs", ENOUGH))];
  if (!same && !METRICS[target]) throw new Error("say with --target which number this change is for (see metrics.mjs)");
  if (!SETS[set]) throw new Error(`no such set: ${set}`);
  for (const n of only?.split(",") ?? []) if (!PARTS.includes(n)) throw new Error(`no such part: ${n}`);
  if (!(pairs >= 1)) throw new Error("how many --pairs?");
  const builds = {};
  for (const side of ["before", "after"]) {
    const out = join(folder, "built", side);
    execFileSync("bun", ["scripts/build.ts"], { cwd: sides[side], env: { ...process.env, ROOM_OUT: out } });
    builds[side] = readFileSync(join(out, "build.txt"), "utf8").trim();
  }
  const plan = { when: new Date().toISOString(), sides, same, target, set, only, pairs, builds, sources: { before: source(sides.before), after: source(sides.after) }, ruler: ruler() };
  write(join(folder, "plan.json"), plan);

  const one = async (side, pair) => {
    const calm = await quiet();
    const out = join(folder, `${String(pair).padStart(2, "0")}-${side}`);
    mkdirSync(out);
    const args = [join(import.meta.dirname, "measure.mjs"), "--at", sides[side], "--dist", join(folder, "built", side), "--out", out, "--set", set, ...(only ? ["--only", only] : [])];
    // (in a group of its own, so that when it takes too long the room it started goes with it)
    const p = spawn(process.execPath, args, { stdio: ["ignore", "pipe", "pipe"], detached: true });
    let log = "";
    for (const s of [p.stdout, p.stderr]) s.on("data", (d) => (log += d));
    const stop = () => {
      try {
        process.kill(-p.pid, "SIGKILL");
      } catch {}
    };
    const late = setTimeout(stop, 25 * 60_000);
    process.once("exit", stop);
    await new Promise((r) => p.once("close", r));
    clearTimeout(late);
    process.off("exit", stop);
    writeFileSync(join(out, "log.txt"), log);
    const file = join(out, "result.json");
    const r = existsSync(file) ? read(file) : { values: {}, dropped: [], failed: [{ part: "all of it", why: log.trim().split("\n").at(-1) ?? "" }] };
    if (source(sides[side]) !== plan.sources[side] || ruler() !== plan.ruler) r.failed.push({ part: "all of it", why: "the files were changed while it was measured" });
    write(join(out, "run.json"), { side, pair, calm, ...r });
    console.log(`# ${pair + 1} of ${pairs}, ${side}: load ${r.load?.toFixed(0) ?? "?"}${calm ? "" : ", a busy Mac"}${r.dropped.length ? `, dropped by the graphics chip ${r.dropped.length}x` : ""}${r.stumbled?.length ? `, second try for ${r.stumbled.map((s) => s.part).join(", ")}` : ""}${r.failed.length ? `, FAILED ${r.failed.map((f) => `${f.part} (${f.why})`).join("; ")}` : ""}`);
  };
  for (const s of ["SIGINT", "SIGTERM"]) process.once(s, () => process.exit(1));
  for (let i = 0; i < pairs; i++) for (const side of i % 2 ? ["after", "before"] : ["before", "after"]) await one(side, i);
  rmSync(join(folder, "built"), { recursive: true, force: true });
}

/** How far two pictures of the same moment are apart: of small squares of them, the one that differs most (0 to 255). */
async function apart(page, p, q) {
  const url = (f) => `data:image/png;base64,${readFileSync(f).toString("base64")}`;
  return await page.evaluate(async (urls) => {
    const px = await Promise.all(urls.map(async (u) => {
      const pic = await createImageBitmap(await (await fetch(u)).blob());
      const c = new OffscreenCanvas(pic.width, pic.height).getContext("2d");
      c.drawImage(pic, 0, 0);
      return c.getImageData(0, 0, pic.width, pic.height);
    }));
    const [p, q] = px;
    if (p.width !== q.width || p.height !== q.height) return 255;
    let most = 0;
    for (let y = 0; y + 16 <= p.height; y += 16) for (let x = 0; x + 16 <= p.width; x += 16) {
      let sum = 0;
      for (let j = 0; j < 16; j++) for (let i = 0; i < 16; i++) for (let k = 0; k < 3; k++) {
        const o = ((y + j) * p.width + x + i) * 4 + k;
        sum += Math.abs(p.data[o] - q.data[o]);
      }
      most = Math.max(most, sum / 768);
    }
    return most;
  }, [url(p), url(q)]);
}

const runs = readdirSync(folder).sort().map((d) => join(folder, d, "run.json")).filter((f) => existsSync(f)).map(read);
const rows = [];
for (const [name, m] of Object.entries(METRICS)) {
  const got = (side) => Object.fromEntries(runs.filter((r) => r.side === side && name in r.values).map((r) => [r.pair, r.values[name]]));
  const p = paired(got("before"), got("after"), m);
  if (p) rows.push({ name, ...p, says: judge(p, m) });
}
const pictures = [];
const chrome = await chromium.launch({ channel: "chrome" });
try {
  const page = await chrome.newPage();
  const most = async (couples) => {
    const all = [];
    for (const [p, q] of couples) if (existsSync(p) && existsSync(q)) all.push(await apart(page, p, q));
    return all.length ? Math.max(...all) : null;
  };
  for (const name of ["day", "night"]) {
    const file = (side, i) => join(folder, `${String(i).padStart(2, "0")}-${side}`, `${name}.png`);
    const all = [...Array(pairs).keys()];
    const between = await most(all.map((i) => [file("before", i), file("after", i)]));
    if (between !== null) pictures.push({ name, between, own: (await most(all.slice(1).map((i) => [file("before", i - 1), file("before", i)]))) ?? 0 });
  }
} finally {
  await chrome.close();
}

const fetched = (side) => new Set(runs.filter((r) => r.side === side).flatMap((r) => r.files ?? []));
const gone = [...fetched("before")].filter((f) => !fetched("after").has(f));
const { verdict, why } = same
  ? { verdict: "NOTHING WAS CHANGED", why: [rows.some((r) => ["better", "worse"].includes(r.says)) ? `noise that looks like something: ${rows.filter((r) => ["better", "worse"].includes(r.says)).map((r) => r.name).join(", ")}` : "and nothing looks as if it had"] }
  : decide({ metrics: METRICS, rows, runs, pictures, target, pairs, only, gone });
const n = (v) => (Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(1));
const sign = (v, unit) => `${v >= 0 ? "+" : ""}${unit ? n(v) : `${(v * 100).toFixed(0)} %`}`;
const between = (r) => (r.n < 2 ? "" : `${sign(r.low, r.unit)} to ${sign(r.high, r.unit)}`);
const drops = (side) => runs.filter((r) => r.side === side).reduce((n, r) => n + r.dropped.length, 0);
const loads = runs.map((r) => r.load ?? 0);
const report = [
  `# ${verdict}`,
  "",
  ...why.map((w) => `- ${w}`),
  "",
  `before ${sides.before} (${plan.builds.before})  `,
  `after ${sides.after} (${plan.builds.after})  `,
  `${plan.set}${only ? `, only ${only}` : ""}, ${pairs} pairs, load ${Math.min(...loads).toFixed(0)} to ${Math.max(...loads).toFixed(0)}, ${runs.filter((r) => !r.calm).length} of ${runs.length} runs on a busy Mac  `,
  `dropped by the graphics chip and measured again: before ${drops("before")}x, after ${drops("after")}x`,
  "",
  "| number | pairs | before | after | change | 95 % sure it is between | says |",
  "|---|---|---|---|---|---|---|",
  ...rows.map((r) => `| ${r.name === target ? `**${r.name}**` : r.name} | ${r.n} | ${n(r.before)} | ${n(r.after)} | ${sign(r.change, r.unit)} | ${between(r)} | ${r.says} |`),
  "",
  ...pictures.map((p) => `- picture, ${p.name}: the square that differs most is ${p.between.toFixed(1)} of 255 apart (${p.own.toFixed(1)} without a change)`),
  ...runs.flatMap((r) => (r.stumbled ?? []).map((s) => `- worked only at the second try: ${r.pair + 1} ${r.side}, ${s.part}: ${s.why}`)),
  ...runs.flatMap((r) => r.failed.map((f) => `- did not work: ${r.pair + 1} ${r.side}, ${f.part}: ${f.why}`)),
].join("\n");
writeFileSync(join(folder, "report.md"), report + "\n");
write(join(folder, "compare.json"), { plan, verdict, why, rows, pictures });
console.log(`\n${report}\n\n${join(folder, "report.md")}`);
process.exit(0);
