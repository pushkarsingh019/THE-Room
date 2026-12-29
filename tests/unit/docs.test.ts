// The guides are followed to the letter, often by a machine: what they point at has to be there.
import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";

const root = join(import.meta.dir, "../..");
const read = (f: string) => readFileSync(join(root, f), "utf8");
const guides = ["*.md", "docs/*.md", "art/*.md", "scripts/perf/*.md"].flatMap((g) => [...new Bun.Glob(g).scanSync({ cwd: root })]).sort();

/** The headings of a page, as GitHub writes them behind a # */
const headings = (page: string) =>
  [...page.replace(/^```[\s\S]*?^```/gm, "").matchAll(/^#+ (.+)$/gm)].map((m) =>
    m[1]!.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").toLowerCase().replace(/[^\p{L}\p{N}_ -]/gu, "").replaceAll(" ", "-"),
  );

test("every link from one page to another leads to a file that is there, and to a heading that is in it", () => {
  expect(guides).toContain("docs/setup-server.md");
  const nowhere: string[] = [];
  for (const f of guides) {
    for (const [, to] of read(f).matchAll(/(?:\]\(|(?:src|srcset|href)=")([^)\s"]+)/g)) {
      if (/^(?:https?:|mailto:|\/)/.test(to!)) continue;
      const [path, heading] = to!.split("#") as [string, string?];
      const target = path ? normalize(join(dirname(f), path)) : f;
      if (!existsSync(join(root, target)) || (heading && !headings(read(target)).includes(heading))) nowhere.push(`${f} -> ${to}`);
    }
  }
  expect(nowhere).toEqual([]);
});

test("every script and page that a guide or a script names is there", () => {
  const nowhere: string[] = [];
  for (const f of [...guides, ".env.example", "compose.yaml", "Dockerfile", ...new Bun.Glob("scripts/*.sh").scanSync({ cwd: root })]) {
    // (docs/next.md is there only while there is something to be done)
    for (const [name] of read(f).matchAll(/\b(?:scripts|docs|deploy|tests\/unit)\/[\w/-]+\.(?:sh|ts|mjs|md)\b/g)) if (name !== "docs/next.md" && !existsSync(join(root, name))) nowhere.push(`${f}: ${name}`);
  }
  expect(nowhere).toEqual([]);
});

test("the settings that the guides name are the ones that are read, on a Mac and with Docker", () => {
  const [mac, docker, example] = [read("scripts/deploy.sh"), read("compose.yaml"), read(".env.example")];
  const inDocker = new Set([...docker.matchAll(/\$\{([A-Z_]+)/g)].map((m) => m[1]!));
  for (const name of ["ASKS_A_DAY", "HELPER_MODEL", "HELPER_EFFORT", "STUN_URLS", "MAP_TILES", "MAP_FINDER", "MAP_CREDIT", "HTTPS_PORT", "HTTPS_ACT_PORT"]) {
    expect([name, read("docs/keeping.md").includes(`\`${name}`), mac.includes(name), inDocker.has(name)]).toEqual([name, true, true, true]);
  }
  // what .env.example has is really asked for (COMPOSE_PROFILES is Docker's own)
  for (const [, name] of example.matchAll(/^(?:# )?([A-Z_]+)=/gm)) if (name !== "COMPOSE_PROFILES") expect([name, inDocker.has(name!)]).toEqual([name, true]);
});

test("the Bun that is asked for on a Mac is the one the room is built and tried with everywhere", () => {
  const [, tried] = JSON.parse(read("package.json")).packageManager.split("@");
  expect([...read("Dockerfile").matchAll(/^FROM oven\/bun:([\d.]+)/gm)].map((m) => m[1])).toEqual([tried, tried]);
  expect(read("scripts/deploy.sh")).toContain(`">=${tried}"`);
  for (const f of ["scripts/deploy.sh", "docs/setup-mac.md"]) expect([f, read(f).includes(`${tried} or newer`)]).toEqual([f, true]);
});
