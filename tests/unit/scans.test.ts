// The scans the room and its furniture are made from: each is fetched by name, used, and credited with what it is for.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ART = join(import.meta.dir, "../../art");
const read = (f: string) => readFileSync(join(ART, f), "utf8");
const listed = read("scans.txt").split("\n").map((l) => l.split("#")[0]!.trim().split(/\s+/)[0]!).filter(Boolean);
const files = ["shell.py", "sofa.py", "table.py", "look.py", ...readdirSync(join(ART, "kinds")).filter((f) => f.endsWith(".py")).map((f) => `kinds/${f}`)];
const code = files.map(read).join("\n");
// the ways a scan is asked for by its name: bring("…"), scan("…"), surfaced("wall", "…"), wood(name, "…"), scan="…"
const ASKED = /(?:\b(?:bring|scan|cut_from)\(|\b(?:surfaced|wood|oiled)\([^,()]+,\s*|\bscan=)"([a-z][a-z0-9_]+)"/g;

describe("scans", () => {
  test("everything that is asked for is in the list, so that it can be fetched", () => {
    const asked = new Set([...code.matchAll(ASKED)].map((m) => m[1]!));
    expect(asked.size).toBeGreaterThan(8);
    expect([...asked].filter((n) => !listed.includes(n))).toEqual([]);
  });

  test("everything in the list is used", () => {
    expect(listed.filter((n) => !new RegExp(`["/]${n}["/]`).test(code))).toEqual([]);
  });

  test("everything in the list is credited, with what it is for", () => {
    const readme = read("README.md");
    const [told, credits] = readme.split("## Whose work this stands on") as [string, string];
    for (const n of listed) {
      expect(told).toContain(`\`${n}\``);
      expect(credits).toContain(`\`${n}\``);
    }
  });
});
