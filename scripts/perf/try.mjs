// One idea for a faster room, from the thought to the proposal. For anybody: a person, or an agent of any make.
//   node scripts/perf/try.mjs start <name> --target drag.steps --why "..." [--from <branch>] [--by <who>]
//   node scripts/perf/try.mjs check [--quick]     in the checkout that start made: is it whole, and is it faster?
//   node scripts/perf/try.mjs propose             a pull request, once everything is shown (it is never merged here)
//   node scripts/perf/try.mjs drop --why "..."    it did not work, and what was learned
//   node scripts/perf/try.mjs list                what was tried already
// What is known about every try is kept in .git/room-perf, which all checkouts on this computer share.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { METRICS } from "./metrics.mjs";
import { failures, ran, scope, suites } from "./rules.mjs";

const [what, ...rest] = process.argv.slice(2);
const arg = (n) => {
  const i = rest.indexOf(`--${n}`);
  return i >= 0 ? rest[i + 1] : undefined;
};
const stop = (why) => {
  console.error(why);
  process.exit(1);
};
const git = (...a) => execFileSync("git", a, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const top = git("rev-parse", "--show-toplevel");
const kept = join(resolve(git("rev-parse", "--git-common-dir")), "room-perf");
mkdirSync(kept, { recursive: true });
const places = process.env.ROOM_PERF_PLACES ?? join(homedir(), ".cache/room-perf");
const read = (f) => JSON.parse(readFileSync(f, "utf8"));
const save = (t) => writeFileSync(join(kept, `${t.name}.json`), JSON.stringify(t, null, 1));
const all = () => readdirSync(kept).filter((f) => f.endsWith(".json")).map((f) => read(join(kept, f))).sort((p, q) => p.at.localeCompare(q.at));
const mine = () => all().find((t) => t.branch === git("branch", "--show-current")) ?? stop("no try belongs to this branch: begin with start");
const line = (t) => `${t.at.slice(0, 10)}  ${t.state.padEnd(9)} ${t.name}  (${t.target})  ${t.why}${t.learned ? `\n            learned: ${t.learned}` : ""}`;

/** A checkout of its own for one commit, with its libraries. */
function checkout(dir, ...how) {
  if (existsSync(dir)) return dir;
  git("worktree", "prune");
  mkdirSync(places, { recursive: true });
  git("worktree", "add", ...how);
  execFileSync("bun", ["install", "--frozen-lockfile"], { cwd: dir, stdio: "ignore" });
  return dir;
}

/** This one commit and nothing else, away from where anybody works. Looked at again before each use. */
function exactly(sha, name) {
  const dir = checkout(join(places, `${name}-${sha.slice(0, 12)}`), "--detach", join(places, `${name}-${sha.slice(0, 12)}`), sha);
  const is = (...a) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8" }).trim();
  if (is("rev-parse", "HEAD") !== sha || is("status", "--porcelain")) stop(`somebody was working in ${dir}, which is only for measuring. Take it away: git worktree remove --force ${dir}`);
  return dir;
}

if (what === "list") {
  console.log(all().map(line).join("\n") || "nothing yet");
} else if (what === "start") {
  const name = rest[0];
  const [target, why] = [arg("target"), arg("why")];
  if (!/^[a-z0-9][a-z0-9-]{2,40}$/.test(name ?? "")) stop("start <name>: small letters, numbers and -");
  if (!METRICS[target] || METRICS[target].keeps || "never" in METRICS[target]) stop(`--target has to be one of: ${Object.keys(METRICS).filter((n) => !METRICS[n].keeps && !("never" in METRICS[n])).join(", ")}`);
  if (!why || why.length < 20) stop("--why: what is slow, how you know, and why this will help. In a sentence");
  if (existsSync(join(kept, `${name}.json`))) stop(`there is a try called ${name} already`);
  const from = arg("from") ?? (git("branch", "--show-current") || stop("--from which branch?"));
  if (spawnSync("git", ["cat-file", "-e", `${from}:scripts/perf/try.mjs`]).status) stop(`${from} has no scripts/perf to measure with: commit or merge it there first`);
  const before = all().filter((t) => t.target === target);
  if (before.length) console.log(`tried for ${target} before:\n${before.map(line).join("\n")}\n`);
  const [base, branch] = [git("rev-parse", from), `perf/${name}`];
  const at = checkout(join(places, name), "-b", branch, join(places, name), base);
  save({ name, branch, target, why, by: arg("by") ?? "", from, base, checkout: at, at: new Date().toISOString(), state: "open", checks: {} });
  console.log(`cd ${at}\nChange one thing, commit it there, and then: node scripts/perf/try.mjs check --quick`);
} else if (what === "drop") {
  const t = mine();
  const learned = arg("why") ?? stop("--why: what was learned. The next one will read it");
  save({ ...t, state: "dropped", learned });
  console.log(`dropped. The branch ${t.branch} stays; the checkout can go: git worktree remove ${t.checkout}`);
} else if (what === "check" || what === "propose") {
  const t = mine();
  if (t.state === "dropped") stop("this one was dropped: begin a new one with start");
  const ruler = exactly(t.base, "base");
  // Judged by the scripts of the commit it began from, this one included, and not by its own.
  if (realpathSync(import.meta.dirname) !== realpathSync(join(ruler, "scripts/perf"))) {
    const r = spawnSync(process.execPath, [join(ruler, "scripts/perf/try.mjs"), what, ...rest], { cwd: top, stdio: "inherit" });
    process.exit(r.status ?? 1);
  }
  if (git("status", "--porcelain")) stop("commit first: what is measured has to be what is proposed");
  if (git("merge-base", t.base, "HEAD") !== t.base) stop("this branch does not come from where the try began");
  const head = git("rev-parse", "HEAD");
  if (head === t.base) stop("nothing was changed yet");
  what === "check" ? await check(t, head, ruler) : propose(t, head);
} else {
  console.log(readFileSync(import.meta.filename, "utf8").split("\n").filter((l) => l.startsWith("//")).map((l) => l.slice(3)).join("\n"));
}

/** Everything that has to be true, the quick things first. What was shown for this commit already is not done again. */
async function check(t, head, ruler) {
  const done = (t.checks[head] ??= {});
  t.tried ??= [];
  const it = exactly(head, "at");
  const out = join(kept, "runs", `${t.name}-${head.slice(0, 10)}`);
  mkdirSync(out, { recursive: true });
  const step = async (name, job) => {
    if (done[name]?.ok) return void console.log(`ok    ${name} (shown before)`);
    // (measuring the same thing until it comes out well is not measuring)
    if (done[name]?.final) stop(`${name} was measured for this commit, and it said: ${done[name].said}\nChange something, or drop it.`);
    console.log(`...   ${name}`);
    done[name] = { ...(await job()), when: new Date().toISOString() };
    exactly(t.base, "base");
    exactly(head, "at");
    t.tried.push({ name, commit: head.slice(0, 10), ok: done[name].ok, said: done[name].said, when: done[name].when });
    if (mine().state === "dropped") stop("it was dropped in the meantime");
    save(t);
    console.log(`${done[name].ok ? "ok   " : "NO   "} ${name}: ${done[name].said}`);
    if (!done[name].ok) stop(`\nStopped at ${name}. Mend it and check again, or: node scripts/perf/try.mjs drop --why "..."`);
  };
  let env = {};
  const run = (dir, file, cmd, ...args) =>
    new Promise((r) => {
      let said = "";
      const log = createWriteStream(join(out, file), { flags: "w" });
      const p = spawn(cmd, args, { cwd: dir, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...env } });
      for (const s of [p.stdout, p.stderr]) s.on("data", (d) => ((said += d), log.write(d), cmd === process.execPath && String(d).startsWith("#") && process.stdout.write(d)));
      p.on("close", (code) => (log.end(), r({ code, said })));
    });
  /**
   * Only what fails here every time, and does not fail where it began, is the doing of the change. Many tests watch the
   * clock, and on a busy Mac one or another of them fails: so again, fewer at a time, up to three times more.
   */
  const tests = (kind) => async () => {
    const every = (dir) => [...(kind === "e2e" ? [] : ["types"]), ...readdirSync(join(dir, "tests", kind)).map((f) => f.match(/^(.+)\.test\.(ts|mjs)$/)?.[1]).filter(Boolean)];
    const broke = (file) => ({ ok: false, said: `the tests did not run to their end: see ${join(out, file)}` });
    const first = await run(it, `${kind}.txt`, "bash", "scripts/test.sh", ...(kind === "e2e" ? ["e2e"] : []));
    if (!ran(first, every(it))) return broke(`${kind}.txt`);
    if (first.code === 0) return { ok: true, said: "all of them pass" };
    env = { AT_ONCE: "2" };
    const which = (left) => (kind === "e2e" ? ["e2e", ...new Set([...left].map((f) => f.split(": ")[0]))] : []);
    const always = failures(first.said);
    const base = await run(ruler, `${kind}-base.txt`, "bash", "scripts/test.sh", ...which(always));
    // (a suite that is new is not there where it began, and then nothing of it failed there)
    const there = every(ruler);
    if (!ran(base, kind === "e2e" ? which(always).slice(1).filter((s) => there.includes(s)) : there)) return broke(`${kind}-base.txt`);
    const old = failures(base.said);
    const own = new Set([...always].filter((f) => !old.has(f)));
    const sometimes = [];
    for (let i = 1; i <= 3 && own.size; i++) {
      const again = await run(it, `${kind}-again-${i}.txt`, "bash", "scripts/test.sh", ...which(own));
      if (!ran(again, kind === "e2e" ? which(own).slice(1) : every(it))) return broke(`${kind}-again-${i}.txt`);
      const now = failures(again.said);
      for (const f of own) if (!now.has(f)) own.delete(f), sometimes.push(f);
    }
    env = {};
    if (own.size) return { ok: false, said: `these fail every time, and did not before: ${[...own].join("; ")}` };
    const also = [...always].filter((f) => old.has(f));
    return { ok: true, sometimes, also, said: ["nothing new fails", also.length && `failed before as well: ${also.join("; ")}`, sometimes.length && `failed once and not again: ${sometimes.join("; ")}`].filter(Boolean).join(". ") };
  };
  const compare = (name, ...more) => async () => {
    const folder = join(out, `${name}-${Date.now()}`);
    const r = await run(it, `${name}.txt`, process.execPath, join(ruler, "scripts/perf/compare.mjs"), "--before", ruler, "--after", it, "--target", t.target, "--out", folder, ...more);
    if (r.code || !existsSync(join(folder, "compare.json"))) return { ok: false, folder, said: `it could not be measured: see ${join(out, `${name}.txt`)}` };
    const { verdict, why, rows } = read(join(folder, "compare.json"));
    return { folder, verdict, why, row: rows.find((x) => x.name === t.target) };
  };
  const shown = (name, ...more) => async () => {
    const r = await compare(name, ...more)();
    return r.said ? r : { ...r, final: ["NO", "NOT KEPT", "LOOK AGAIN", "KEEP"].includes(r.verdict), ok: r.verdict === "KEEP" || r.verdict === "LOOK AGAIN", said: `${r.verdict}: ${r.why.join("; ")} (${join(r.folder, "report.md")})` };
  };

  await step("what it touches", () => {
    const { no, look } = scope(git("diff", "--name-status", "--no-renames", `${t.base}..HEAD`).split("\n").filter(Boolean).map((l) => ({ how: l[0], path: l.split("\t")[1] })));
    return { ok: !no.length, look, said: no.join("; ") || look.join("; ") || "only the app" };
  });
  await step("types and unit tests", tests("unit"));
  await step("a first look", async () => {
    const r = await compare("quick", "--only", part(t.target), "--pairs", "3")();
    if (r.said) return r;
    const good = r.row && (METRICS[t.target].better === "less" ? r.row.change < 0 : r.row.change > 0);
    return { ...r, final: !!r.row, ok: !!good, said: r.row ? `${t.target} went from ${r.row.before} to ${r.row.after}${good ? "" : ", which is no better"} (${join(r.folder, "report.md")})` : `${t.target} could not be measured` };
  });
  if (rest.includes("--quick")) return void console.log("\nThat was the quick part. All of it, about two hours on a quiet Mac: node scripts/perf/try.mjs check");
  await step("browser tests", tests("e2e"));
  await step("compared", shown("climb"));
  await step("compared elsewhere", shown("held", "--set", "held"));
  console.log("\nEverything is shown. Now: node scripts/perf/try.mjs propose");
}
/** The part of a measurement a number comes from. */
function part(name) {
  if (name === "memory.table.mb") return "table";
  return name.startsWith("memory.") ? "work" : name.split(".")[0];
}

function propose(t, head) {
  const NEEDS = ["what it touches", "types and unit tests", "a first look", "browser tests", "compared", "compared elsewhere"];
  const done = t.checks[head] ?? {};
  const missing = NEEDS.filter((n) => !done[n]?.ok);
  if (missing.length) stop(`not shown for this commit: ${missing.join(", ")}. First: node scripts/perf/try.mjs check`);
  const eyes = [...done["what it touches"].look, ...["types and unit tests", "browser tests"].flatMap((n) => [...(done[n].sometimes ?? []).map((f) => `a test that does not always pass: ${f}`), ...(done[n].also ?? []).map((f) => `a test that fails, as it did before: ${f}`)]), ...["compared", "compared elsewhere"].filter((n) => done[n].verdict === "LOOK AGAIN").flatMap((n) => done[n].why.map((w) => `${n}: ${w}`))];
  if (git("rev-parse", t.from) !== t.base) eyes.push(`${t.from} has moved on since this was measured`);
  const measured = (t.tried ?? []).filter((x) => ["a first look", "compared", "compared elsewhere"].includes(x.name));
  if (measured.length > 3) eyes.push(`it was measured ${measured.length} times until it came out like this, and the best of many is partly luck (see below)`);
  const others = all().filter((o) => o.target === t.target && o.name !== t.name).length;
  const title = git("log", "-1", "--format=%s");
  const body = [
    `**What for:** ${t.target}, ${METRICS[t.target].what}`,
    `**Why:** ${t.why}`,
    "",
    ...(eyes.length ? ["**Somebody has to look at this:**", ...eyes.map((e) => `- ${e}`), ""] : []),
    "| shown | |",
    "|---|---|",
    ...NEEDS.map((n) => `| ${n} | ${done[n].said.replaceAll(kept, ".git/room-perf").replaceAll("|", "/")} |`),
    "",
    `Measured: ${head.slice(0, 10)} against ${t.base.slice(0, 10)} of \`${t.from}\`. ${others} other ${others === 1 ? "try" : "tries"} for the same number.${t.by ? ` By ${t.by}.` : ""}`,
    "",
    "Everything that was measured on the way:",
    ...measured.map((x) => `- ${x.commit}, ${x.name}: ${x.said.replaceAll(kept, ".git/room-perf")}`),
    ...["compared", "compared elsewhere"].flatMap((n) => ["", `<details><summary>${n}</summary>`, "", readFileSync(join(done[n].folder, "report.md"), "utf8").replace(/^(before|after) .*\n/gm, ""), "</details>"]),
  ].join("\n");
  const file = join(kept, `${t.name}.md`);
  writeFileSync(file, `# ${title}\n\n${body}\n`);
  const remotes = git("remote").split("\n").filter(Boolean);
  const remote = remotes.includes("origin") ? "origin" : remotes[0];
  if (remotes.length > 1 && remote !== "origin") stop(`which remote? Call one of them origin: ${remotes.join(", ")}`);
  if (!remote) {
    save({ ...t, state: "proposed", proposal: file });
    return void console.log(`There is no remote to open a pull request on, so it is here: ${file}\nTo look at it: git diff ${t.base.slice(0, 10)}..${t.branch}`);
  }
  const words = join(kept, `${t.name}.body.md`);
  writeFileSync(words, body);
  const repo = execFileSync("gh", ["repo", "view", git("remote", "get-url", remote), "--json", "nameWithOwner", "-q", ".nameWithOwner"], { encoding: "utf8" }).trim();
  if (spawnSync("git", ["ls-remote", "--exit-code", "--heads", remote, t.from]).status) stop(`${t.from} is not on ${repo} yet, so nothing can be proposed for it there. The owner has to push it first`);
  // (this commit and no later one)
  execFileSync("git", ["push", remote, `${head}:refs/heads/${t.branch}`], { stdio: "inherit" });
  if (t.proposal?.startsWith("https://")) {
    execFileSync("gh", ["pr", "edit", t.proposal, "--title", title, "--body-file", words]);
    if (eyes.length) spawnSync("gh", ["pr", "ready", t.proposal, "--undo"]);
    save({ ...t, state: "proposed" });
    return void console.log(t.proposal);
  }
  const url = execFileSync("gh", ["pr", "create", "--repo", repo, "--head", t.branch, "--base", t.from, "--title", title, "--body-file", words, ...(eyes.length ? ["--draft"] : [])], { encoding: "utf8" }).trim();
  save({ ...t, state: "proposed", proposal: url });
  console.log(url);
}
