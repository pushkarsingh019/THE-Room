// What a change for speed may touch, and which failing tests are its own. Without doing anything, so that it can be tested.

/** The ruler. A change that moves these can not be measured with them. */
const RULER = [/^scripts\/perf\//, /^tests\/unit\/perf-/, /^AGENTS\.md$/, /^CLAUDE\.md$/];
/** Never part of a change for speed: they reach the room that is running, or belong to somebody else. */
const HANDS_OFF = [/^scripts\/(deploy|check-deployed|tailscale)/, /^(deploy\/|compose\.yaml$|Dockerfile$)/, /^\.github\//];
/** Allowed, but a person has to know. */
const ASK = [
  [/^(package\.json|bun\.lock)$/, "it changes which libraries are used"],
  [/^src\/shared\//, "it changes what is saved or sent, which the release that is running has to understand as well"],
  [/^scripts\//, "it changes how the room is built or tested"],
  [/^art\//, "it changes how the room was made"],
];

/** `files` are { how, path }, `how` being git's letter: A for new, M, D, R. Gives what forbids it, and what somebody has to look at. */
export function scope(files) {
  const no = [];
  const look = new Set();
  for (const { how, path } of files) {
    if (RULER.some((r) => r.test(path))) no.push(`${path} is what it is measured with`);
    else if (HANDS_OFF.some((r) => r.test(path))) no.push(`${path} is not to be touched`);
    else if (path.startsWith("tests/") && how !== "A") look.add(`it changes a test that was there: ${path}`);
    else for (const [r, why] of ASK) if (r.test(path)) look.add(`${why}: ${path}`);
  }
  return { no, look: [...look] };
}

/** What failed, by name and without times and numbers, from what scripts/test.sh printed. */
export function failures(said) {
  const all = new Set();
  let suite = "";
  for (const line of said.split("\n")) {
    const head = line.match(/^=== (.+)$/);
    if (head) suite = head[1];
    const one = line.match(/^\s*\(fail\) (.+?)(?: \[[\d.]+m?s\])?$/) ?? line.match(/^\s*not ok \d+ - (.+)$/) ?? line.match(/^(\S+\(\d+,\d+\): error TS\d+: .+)$/);
    if (one) all.add(`${suite}: ${one[1].replace(/\(\d+,\d+\)/, "").trim()}`);
  }
  // (a suite that broke off before it could say which test)
  for (const s of suites(said)) if (![...all].some((f) => f.startsWith(`${s}: `))) all.add(`${s}: all of it`);
  return all;
}
/** Whether these suites were all run to their end, whatever came of it: silence is not a pass. */
export function ran({ code, said }, wanted) {
  if (code !== 0 && code !== 1) return false;
  const told = new Set([...said.matchAll(/^(?:ok|FAIL)\s+(\S+) \(\d+ s\)/gm)].map((m) => m[1]));
  return wanted.every((s) => told.has(s)) && (code === 0) === !suites(said).length;
}
export const suites = (said) => [...said.matchAll(/^FAIL\s+(\S+)/gm)].map((m) => m[1]);
