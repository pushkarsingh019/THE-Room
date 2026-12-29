// The script that connects the record player to Music: once it is connected, it asks nothing and plays nothing. Nothing of
// this Mac is touched: what builds, signs, opens and remembers is stood in for, and everything lies in a folder of its own.
import { expect, test } from "bun:test";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = join(import.meta.dir, "../..");
/** (what it stands on, and what it is for, is there on a Mac only) */
const onMac = test.if(process.platform === "darwin");

function aMac() {
  const at = mkdtempSync(join(tmpdir(), "setup-"));
  for (const d of ["scripts", "music", "bin"]) mkdirSync(join(at, d));
  cpSync(join(root, "scripts/records.sh"), join(at, "scripts/records.sh"));
  cpSync(join(root, "music/Info.plist"), join(at, "music/Info.plist"));
  writeFileSync(join(at, "music/main.swift"), "// one\n");
  const says = (name: string, body: string) => (writeFileSync(join(at, "bin", name), `#!/bin/bash\n${body}\n`), chmodSync(join(at, "bin", name), 0o755));
  // (one that can have a record player, whichever Mac this runs on: GitHub's may still be on the macOS before)
  says("sw_vers", "echo 26.0");
  says("uname", `[ "$*" = -m ] && echo arm64 || echo Darwin`);
  says("xcode-select", `echo "${at}"`);
  // (a program that is built is any small one)
  says("xcrun", `[ "$1" = --find ] && exit 0\nwhile [ $# -gt 1 ]; do [ "$1" = -o ] && { cp /usr/bin/true "$2"; exit; }; shift; done`);
  // a certificate is a rule that names it; without one macOS goes by the very bytes
  says("codesign", `args=()\nfor a in "$@"; do case "$a" in cert-*) args+=(- "-r=designated => identifier \\"com.pushkar.room-records\\" and info[Made] = \\"$a\\"");; *) args+=("$a");; esac; done
last="\${args[\${#args[@]}-1]}"\ncase "$*" in *cert-*) /usr/libexec/PlistBuddy -c "Add :Made string $(printf '%s\\n' "$@" | grep '^cert-')" "$last/Contents/Info.plist";; esac\nexec /usr/bin/codesign "\${args[@]}"`);
  says("defaults", `[ -e "${at}/heard" ] && echo 1`);
  says("open", `echo opened >> "${at}/opened"\nwhile [ $# -gt 1 ]; do shift; done\necho ok. >> "$1"\ntouch "${at}/heard"`);
  const app = join(at, "Room Records.app");
  const run = (word: string[] = [], env: Record<string, string> = {}) => {
    const p = Bun.spawnSync(["bash", join(at, "scripts/records.sh"), ...word], {
      env: { PATH: `${at}/bin:/usr/bin:/bin:/usr/sbin`, HOME: at, RECORDS_APP: app, RECORDS_SIGN: "cert-one", RECORDS_OPEN: join(at, "bin/open"), ...env },
    });
    return { code: p.exitCode, says: p.stdout.toString() + p.stderr.toString() };
  };
  return {
    app,
    run,
    opened: () => (existsSync(join(at, "opened")) ? readFileSync(join(at, "opened"), "utf8").trim().split("\n").length : 0),
    changes: (to: string) => writeFileSync(join(at, "music/main.swift"), to),
    built: () => readFileSync(join(app, "Contents/Resources/source.txt"), "utf8"),
    gone: () => rmSync(app, { recursive: true }),
    end: () => rmSync(at, { recursive: true, force: true }),
  };
}

onMac("it is set up once: after that nothing is asked and nothing played, unless somebody says so", () => {
  const m = aMac();
  try {
    expect(m.run(["status"]).code).toBe(1);
    expect(m.run()).toMatchObject({ code: 0, says: expect.stringContaining("built:") });
    expect(m.opened()).toBe(1);
    expect(m.run(["status"])).toMatchObject({ code: 0, says: expect.stringContaining("connected") });
    const first = m.built();
    expect(m.run().says).toContain("connected already");
    // the program is another one: it is built, and that is all
    m.changes("// two\n");
    expect(m.run()).toMatchObject({ code: 0, says: expect.stringContaining("connected already") });
    expect(m.built()).not.toBe(first);
    expect(m.opened()).toBe(1);
    expect(m.run(["again"]).code).toBe(0);
    expect(m.opened()).toBe(2);
    // signed in another way it is another program to macOS, and that does ask
    m.changes("// three\n");
    expect(m.run([], { RECORDS_SIGN: "cert-two" }).code).toBe(0);
    expect(m.opened()).toBe(3);
  } finally {
    m.end();
  }
}, 30_000);

onMac("a deploy builds it by itself, opens nothing, and does not lose the leave that was given", () => {
  const m = aMac();
  const deploy = (env = {}) => m.run(["build"], { RECORDS_KEEP: "1", ...env });
  try {
    // in a place where there was none, after it was connected in another one
    m.run();
    m.gone();
    expect(deploy().code).toBe(0);
    expect(m.run(["status"]).code).toBe(0);
    m.changes("// two\n");
    expect(deploy().code).toBe(0);
    const two = m.built();
    expect(m.run(["status"]).code).toBe(0);
    // with another certificate, or none, macOS would ask again: then the one that is there stays, and it says so
    m.changes("// three\n");
    for (const RECORDS_SIGN of ["cert-two", "-"]) {
      const r = deploy({ RECORDS_SIGN });
      expect(r).toMatchObject({ code: 0, says: expect.stringContaining("goes on with the program it has") });
      expect(m.built()).toBe(two);
    }
    expect(m.opened()).toBe(1);
  } finally {
    m.end();
  }
}, 30_000);

test("the deploy script does so, once the room is up", () => {
  const s = readFileSync(join(root, "scripts/deploy.sh"), "utf8");
  expect(s.indexOf("RECORDS_KEEP=1 bash")).toBeGreaterThan(s.indexOf('echo "deployed release'));
});
