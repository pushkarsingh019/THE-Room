import { expect, test } from "bun:test";
// @ts-ignore (a script, without types)
import { failures, ran, scope, suites } from "../../scripts/perf/rules.mjs";

test("the ruler and the running room are not to be touched", () => {
  for (const path of ["scripts/perf/metrics.mjs", "tests/unit/perf-verdict.test.ts", "scripts/deploy.sh", "AGENTS.md"]) expect(scope([{ how: "M", path }]).no).toHaveLength(1);
  expect(scope([{ how: "M", path: "src/client/store.ts" }, { how: "A", path: "tests/unit/new.test.ts" }])).toEqual({ no: [], look: [] });
});
test("a changed test, a new library and what is saved are for somebody to look at", () => {
  for (const path of ["tests/unit/doc.test.ts", "package.json", "src/shared/doc.ts", "scripts/build.ts"]) {
    const { no, look } = scope([{ how: "M", path }]);
    expect([no.length, look.length]).toEqual([0, 1]);
  }
  expect(scope([{ how: "D", path: "tests/e2e/call.test.mjs" }]).look).toHaveLength(1);
});

const said = `ok    types (3 s)
FAIL  furniture (1 s)
FAIL  call (40 s)
FAIL  types (2 s)
FAIL  gone (0 s)

=== furniture
(fail) the pieces > cushion: whole [30.48ms]
=== call
not ok 4 - they hear each other
=== types
src/a.ts(3,14): error TS2322: Type 'x' is not assignable.
=== gone
killed`;
test("what failed, whatever time it took and wherever it stands", () => {
  expect(suites(said)).toEqual(["furniture", "call", "types", "gone"]);
  expect([...failures(said)]).toEqual(["furniture: the pieces > cushion: whole", "call: they hear each other", "types: src/a.ts: error TS2322: Type 'x' is not assignable.", "gone: all of it"]);
  expect(failures(said.replace("30.48ms", "9.1ms").replace("not ok 4", "not ok 7").replace("(3,14)", "(90,1)"))).toEqual(failures(said));
});
test("silence is not a pass", () => {
  const all = "ok    types (3 s)\nok    doc (0 s)\n";
  expect(ran({ code: 0, said: all }, ["types", "doc"])).toBe(true);
  expect(ran({ code: 1, said: all.replace("ok    doc", "FAIL  doc") }, ["types", "doc"])).toBe(true);
  // killed, broken off before one of them, or failed without saying what
  expect(ran({ code: null, said: all }, ["types", "doc"])).toBe(false);
  expect(ran({ code: 0, said: all }, ["types", "doc", "room"])).toBe(false);
  expect(ran({ code: 1, said: all }, ["types", "doc"])).toBe(false);
  expect(ran({ code: 1, said: "error: the build broke" }, [])).toBe(false);
});
