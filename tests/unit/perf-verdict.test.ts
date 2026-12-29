import { expect, test } from "bun:test";
// @ts-ignore (a script, without types)
import { decide, judge, paired } from "../../scripts/perf/verdict.mjs";

const less = { better: "less", least: 0.1 };
const more = { better: "more", least: 0.1 };
const runs = (v: number[]) => Object.fromEntries(v.map((x, i) => [i, x]));
const says = (before: number[], after: number[], m: object = less) => judge(paired(runs(before), runs(after), m), m);
const base = [100, 104, 98, 101, 97, 102];
const six = (v: number) => Array(6).fill(v);

test("a third faster is better, and the other way round worse", () => {
  const fast = base.map((v) => v * 0.67);
  expect(says(base, fast)).toBe("better");
  expect(says(fast, base)).toBe("worse");
  expect(says(base, fast, more)).toBe("worse");
});
test("nothing changed", () => expect(says(base, [101, 99, 100, 102, 98, 100])).toBe("the same"));
test("a sure change that nobody would care about", () => expect(says(base, base.map((v) => v * 0.96))).toBe("the same"));
test("surely better, but not surely by enough", () => expect(says(six(100), [82, 85, 88, 92, 93, 94])).toBe("no worse"));
test("exactly as much as matters is enough", () => expect(says(six(100), six(90))).toBe("better"));
test("one lucky run does not make it better", () => expect(says([100, 180, 90, 160, 110, 150], [40, 170, 120, 150, 130, 140])).toBe("can't tell"));
test("a busy moment falls on both of a pair", () => expect(says([100, 300, 100, 200], [101, 296, 99, 203])).toBe("the same"));
test("a record that stands still is worse than one that turns", () => expect(says(six(60), six(0), more)).toBe("worse"));
test("sent away from the table once: not shown to be as good", () => expect(says(six(100), [100, 100, 100, 100, 100, 0], { better: "more", by: 3 })).toBe("maybe worse"));
test("two slow runs in six are not hidden by the middle", () => expect(says(six(5), [5, 5, 5, 5, 100, 100], { better: "less", least: 0.1, by: 2 })).toBe("maybe worse"));
test("a small change of a small number is let be", () => expect(says(six(0.6), six(0.9), { better: "less", least: 0.1, by: 2 })).toBe("the same"));
test("what must never happen: once is enough, in a run without its other half too, and also when it happened before", () => {
  const never = { better: "less", never: 0 };
  expect(says([0, 0, 0], [0, 1, 0], never)).toBe("worse");
  expect(says([1, 0, 0], [1, 1, 1], never)).toBe("worse");
  expect(says([0, 0], [0, 0, 3], never)).toBe("worse");
  expect(says([0, 0, 0], [0, 0, 0], never)).toBe("the same");
});

const metrics = { fast: less, other: less, smooth: { ...more, keeps: true }, lost: { better: "less", never: 0 } };
const good = { fast: "better", other: "the same", smooth: "the same", lost: "the same" };
const all = (change: (side: string, pair: number) => object = () => ({})) =>
  ["before", "after"].flatMap((side) => [0, 1, 2, 3, 4, 5].map((pair) => ({ side, pair, calm: true, failed: [], dropped: [], ...change(side, pair) })));
const what = (over: { says?: object; [k: string]: unknown } = {}) => {
  const { says, ...rest } = over;
  const rows = Object.entries({ ...good, ...says }).filter(([, s]) => s).map(([name, says]) => ({ name, says }));
  const pictures = ["day", "night"].map((name) => ({ name, between: 1, own: 1 }));
  return decide({ metrics, rows, runs: all(), pictures, target: "fast", pairs: 6, only: undefined, ...rest }).verdict;
};

test("better, and nothing else is worse", () => expect(what()).toBe("KEEP"));
test("not better", () => expect(what({ says: { fast: "the same" } })).toBe("NOT KEPT"));
test("something it was not for is worse, or it looks different", () => {
  expect(what({ says: { other: "worse" } })).toBe("LOOK AGAIN");
  expect(what({ pictures: ["day", "night"].map((name) => ({ name, between: 30, own: 1 })) })).toBe("LOOK AGAIN");
});
test("it gives something up", () => {
  expect(what({ says: { smooth: "worse" } })).toBe("NO");
  expect(what({ says: { lost: "worse" } })).toBe("NO");
});
test("what is not known never counts for it", () => {
  expect(what({ says: { smooth: "can't tell" } })).toBe("NOT SURE");
  expect(what({ says: { smooth: undefined } })).toBe("NOT SURE");
  expect(what({ only: "open" })).toBe("NOT SURE");
  expect(what({ pairs: 3 })).toBe("NOT SURE");
  expect(what({ pictures: [] })).toBe("NOT SURE");
  expect(what({ runs: all((_, pair) => ({ calm: pair > 2 })) })).toBe("NOT SURE");
  expect(what({ runs: all().slice(0, 11) })).toBe("NOT SURE");
  expect(what({ target: "smooth", says: { smooth: "better" } })).toBe("NOT SURE");
});
test("it looks worse, but not surely: somebody has to look", () => {
  expect(says(six(100), [100, 100, 100, 100, 20, 20], more)).toBe("maybe worse");
  expect(what({ says: { other: "maybe worse" } })).toBe("LOOK AGAIN");
  expect(what({ says: { smooth: "maybe worse" } })).toBe("NOT SURE");
  expect(what({ gone: ["/room/fine.room"] })).toBe("LOOK AGAIN");
});
test("what works only at the second try", () => {
  const twice = (n: number, m = 0) => all((side, pair) => (pair < (side === "after" ? n : m) ? { stumbled: [{ part: "table" }] } : {}));
  expect(what({ runs: twice(2) })).toBe("NOT SURE");
  expect(what({ runs: twice(1) })).toBe("LOOK AGAIN");
  expect(what({ runs: twice(2, 2) })).toBe("KEEP");
});
test("what stopped working is worse than slow, unless it did not work before either", () => {
  const broken = { failed: [{ part: "table", why: "" }] };
  expect(what({ runs: all((side, pair) => (side === "after" && !pair ? broken : {})) })).toBe("NO");
  expect(what({ runs: all((_, pair) => (pair ? {} : broken)) })).toBe("NOT SURE");
  // (another part that failed before does not make up for it)
  expect(what({ runs: all((side, pair) => (pair ? {} : side === "after" ? broken : { failed: [{ part: "open", why: "" }] })) })).toBe("NO");
  expect(what({ runs: all((side, pair) => (side === "after" && pair < 2 ? { dropped: [{}] } : {})) })).toBe("NOT SURE");
});
