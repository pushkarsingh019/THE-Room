// Whether a number really changed, and what that means for the change. Nothing here measures anything, so that all of it
// can be tried with made-up runs (tests/unit/perf-verdict.test.ts).

/** Student's t for 95 %, by how many pairs there are less one. */
const T = [Infinity, 12.71, 4.3, 3.18, 2.78, 2.57, 2.45, 2.36, 2.31, 2.26, 2.23, 2.2, 2.18, 2.16, 2.14, 2.13, 2.12, 2.11, 2.1, 2.09, 2.09];
const middle = (v) => {
  const s = [...v].sort((a, b) => a - b);
  return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2;
};
/** Fewer pairs than this are for a first look. */
export const ENOUGH = 6;

/**
 * Both sides pair by pair; `before` and `after` are { pair: value }. `low` and `high` are where the change lies with 95 %
 * sureness: a share of before, or in the number's own unit (`unit`) when it has a threshold in that or can be nothing.
 */
export function paired(before, after, m) {
  const ids = Object.keys(before).filter((i) => i in after);
  if (!ids.length) return null;
  const [p, q] = [ids.map((i) => before[i]), ids.map((i) => after[i])];
  const unit = m.by !== undefined || [...p, ...q].some((v) => v <= 0);
  const steps = p.map((v, i) => (unit ? q[i] - v : Math.log(q[i] / v)));
  const mean = steps.reduce((a, b) => a + b, 0) / steps.length;
  const sd = Math.sqrt(steps.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(1, steps.length - 1));
  const half = steps.length > 1 ? ((T[steps.length - 1] ?? 2.09) * sd) / Math.sqrt(steps.length) : Infinity;
  const as = (v) => (unit ? v : Math.exp(v) - 1);
  return { n: ids.length, unit, before: middle(p), after: middle(q), change: as(mean), low: as(mean - half), high: as(mean + half), most: Math.max(...Object.values(after)) };
}

/**
 * "better": surely, and by as much as matters. "worse": surely worse, by as much as matters. "the same": whatever changed
 * is surely less than that. "no worse": it may be better. "maybe worse": it looks twice as much worse as matters, and is not sure. Else "can't tell".
 */
export function judge(p, m) {
  // what must never happen is not a matter of chance, nor of whether it happened before as well
  if ("never" in m) return p.most > m.never ? "worse" : "the same";
  if (p.n < 3) return "can't tell";
  const share = (m.least ?? 0) * (p.unit ? Math.abs(p.before) : 1);
  const matters = Math.max(share, p.unit ? (m.by ?? 0) : 0);
  const e = 1e-9 + matters * 1e-6;
  // from here on more is good
  const [low, mid, high] = m.better === "less" ? [-p.high, -p.change, -p.low] : [p.low, p.change, p.high];
  if (low >= matters - e && low > 0) return "better";
  if (high < 0 && mid <= -matters + e) return "worse";
  if (low > -matters - e) return high < matters + e ? "the same" : "no worse";
  return mid <= -2 * matters ? "maybe worse" : "can't tell";
}

/**
 * What to do with the change. `rows` are { name, says }, `runs` are { side, pair, calm, failed, dropped }, `pictures`
 * { name, between, own }, `gone` the files that are not fetched any more when the room is opened. What is not known never counts in favour of a change.
 */
export function decide({ metrics, rows, runs, pictures, target, pairs, only, gone = [] }) {
  const by = Object.fromEntries(rows.map((r) => [r.name, r.says]));
  const of = (side) => runs.filter((r) => r.side === side);
  const failing = (side) => new Set(of(side).flatMap((r) => r.failed.map((f) => (f.dropped ? "" : f.part))).filter(Boolean));
  const drops = (side) => of(side).reduce((n, r) => n + (r.dropped?.length ?? 0), 0);
  const guards = Object.keys(metrics).filter((n) => metrics[n].keeps || metrics[n].guard || "never" in metrics[n]);

  const no = guards.filter((n) => by[n] === "worse").map((n) => `${n} is ${"never" in metrics[n] ? `more than ${metrics[n].never}` : "worse"}`);
  for (const p of failing("after")) if (!failing("before").has(p)) no.push(`${p} does not work any more`);
  if (no.length) return { verdict: "NO", why: no };

  const unsure = [];
  if (only) unsure.push("only some parts were measured");
  if (pairs < ENOUGH) unsure.push(`${pairs} pairs are a first look, it takes ${ENOUGH}`);
  if (of("before").length < pairs || of("after").length < pairs) unsure.push("not every run was made");
  if (runs.some((r) => r.failed.length)) unsure.push(`${runs.filter((r) => r.failed.length).length} runs did not get through`);
  if (new Set(runs.map((r) => r.fixture).filter(Boolean)).size > 1) unsure.push("not every run began with the same room");
  if (drops("after") >= drops("before") + 2) unsure.push("the graphics chip drops the page more often");
  const stumbles = (side) => of(side).flatMap((r) => r.stumbled ?? []);
  const [more, less] = [stumbles("after").length, stumbles("before").length];
  if (more >= less + 2) unsure.push(`it worked only at the second try more often than before (${more} times, before ${less})`);
  if (runs.filter((r) => !r.calm).length > runs.length / 3) unsure.push("other things were hard at work on this Mac");
  if (metrics[target].keeps || "never" in metrics[target]) unsure.push(`${target} is there to be kept, not to be the target`);
  if (by[target] !== "better") return { verdict: unsure.length ? "NOT SURE" : "NOT KEPT", why: [`${target} ${by[target] ? `says: ${by[target]}` : "was not measured"}`, ...unsure] };
  for (const n of guards) if (!["the same", "no worse", "better"].includes(by[n])) unsure.push(`${n} ${by[n] ? `says: ${by[n]}` : "was not measured"}`);
  for (const n of ["day", "night"]) if (!pictures.some((p) => p.name === n)) unsure.push(`there is no picture of the ${n}`);
  for (const p of pictures) if (p.own > ALIKE) unsure.push(`the pictures of the ${p.name} are not alike even without a change`);
  if (unsure.length) return { verdict: "NOT SURE", why: unsure };

  const look = rows.filter((r) => r.says.endsWith("worse") && r.says !== "no worse").map((r) => `${r.name} is ${r.says}`);
  if (more > less) look.push(`something worked only at the second try: ${stumbles("after").map((s) => s.part).join(", ")}`);
  if (gone.length) look.push(`when it is opened these are not fetched any more, or only later: ${gone.join(", ")}`);
  for (const p of pictures) if (p.between > ALIKE) look.push(`the ${p.name} looks different`);
  return look.length ? { verdict: "LOOK AGAIN", why: look } : { verdict: "KEEP", why: [`${target} is better and nothing else is worse`] };
}
/** Two pictures are alike when no small square of them is further apart than this (of 255). */
export const ALIKE = 8;
