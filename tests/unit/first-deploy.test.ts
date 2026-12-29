// The first time somebody puts a room on a Mac: whatever is missing is said in a sentence, before anything is touched. Who
// has a room already never comes this way again, so only this would notice. Nothing of this Mac is reached: launchctl and
// tailscale are stood in for, and where the script looks for the real ones it finds an empty folder of its own.
import { expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const scripts = ["deploy.sh", "tailscale.sh", "records.sh"].map((name) => [name, readFileSync(join(import.meta.dir, "../../scripts", name), "utf8")] as const);
/** (these are about macOS: on Linux the script goes on to another one) */
const onMac = test.if(process.platform === "darwin");
const signedIn = { BackendState: "Running", TailscaleIPs: ["fd7a::1", "100.64.0.0"], Self: { DNSName: "anas-mac.example.ts.net." }, CertDomains: ["anas-mac.example.ts.net"] };

/** Runs the script on a Mac that has nothing but these; `tailscale` is what it says of itself, or null when it does not answer.
 *  `before`: the settings that were there already, and `lived`: a room has come up there once. */
function onANewMac({ bun = true, tailscale, before, lived }: { bun?: boolean; tailscale?: object | null; before?: string; lived?: boolean }, ...word: string[]) {
  const at = mkdtempSync(join(tmpdir(), "first-"));
  try {
    for (const d of ["scripts", "bin", "home"]) mkdirSync(join(at, d));
    const kept = join(at, "home/.local/share/room");
    if (before) (mkdirSync(join(kept, "releases/one"), { recursive: true }), writeFileSync(join(kept, "config.env"), before));
    if (lived) symlinkSync(join(kept, "releases/one"), join(kept, "current"));
    const real = /\/opt\/homebrew\/bin|\/usr\/local\/bin|\/Applications(?=\/Tailscale)/g;
    for (const [name, script] of scripts) writeFileSync(join(at, "scripts", name), script.replace(real, `${at}/none`));
    const says = (name: string, body: string) => (writeFileSync(join(at, "bin", name), `#!/bin/bash\n${body}\n`), chmodSync(join(at, "bin", name), 0o755));
    says("uname", "echo Darwin");
    says("launchctl", `echo "launchctl $*" >> "${at}/calls"`);
    if (tailscale !== undefined) says("tailscale", `echo "tailscale $*" >> "${at}/calls"\n[ "$1" != status ] || ${tailscale ? `echo '${JSON.stringify(tailscale, null, 2)}'` : "exit 1"}\n[ "$1" != ip ] || echo 100.64.0.0`);
    if (bun) symlinkSync(process.execPath, join(at, "bin/bun"));
    const p = Bun.spawnSync(["/bin/bash", join(at, "scripts/deploy.sh"), ...word], { env: { PATH: `${at}/bin:/usr/bin:/bin:/usr/sbin`, HOME: join(at, "home") } });
    const conf = join(kept, "config.env");
    return {
      code: p.exitCode,
      says: p.stdout.toString() + p.stderr.toString(),
      left: readdirSync(join(at, "home")),
      conf: existsSync(conf) ? readFileSync(conf, "utf8") : "",
      calls: existsSync(join(at, "calls")) ? readFileSync(join(at, "calls"), "utf8") : "",
    };
  } finally {
    rmSync(at, { recursive: true, force: true });
  }
}

onMac("what is missing is said, and nothing has been touched", () => {
  for (const [mac, said] of [
    [{ bun: false, tailscale: signedIn }, "Bun is not installed"],
    [{}, "Tailscale is not on this computer"],
    [{ tailscale: null }, "Tailscale is not connected on this computer."],
    [{ tailscale: { BackendState: "NeedsLogin", TailscaleIPs: null, Self: { DNSName: "" } } }, "(it says: NeedsLogin)"],
    [{ tailscale: { ...signedIn, CertDomains: null } }, "https://anas-mac.example.ts.net, and that name becomes public for good"],
  ] as const) {
    const r = onANewMac(mac);
    expect(r).toMatchObject({ code: 1, left: [], says: expect.stringContaining(said) });
    expect(r.calls).not.toMatch(/serve --bg|bootstrap/);
  }
}, 30_000);

onMac("a question is not a wish to have a room put there", () => {
  for (const word of ["--help", "help", "satus"]) expect(onANewMac({ tailscale: signedIn }, word)).toMatchObject({ code: 2, left: [], calls: "", says: expect.stringContaining("deploy.sh links") });
  for (const word of ["status", "links"]) expect(onANewMac({ tailscale: signedIn }, word)).toMatchObject({ code: 1, left: [], calls: "" });
}, 30_000);

onMac("with everything there it goes on, under the name and the address Tailscale gives this Mac", () => {
  // (as far as building it: there is nothing to build in this folder)
  const r = onANewMac({ tailscale: signedIn });
  expect(r.code).not.toBe(0);
  expect(r.conf).toContain("\nTS_NAME=anas-mac.example.ts.net\nTS_IP=100.64.0.0\n");
  expect(r.calls).not.toMatch(/serve --bg|bootstrap/);
}, 30_000);

onMac("whoever stops it to give the Mac another name gets a room of that name; a room that is there keeps its own", () => {
  const first = onANewMac({ tailscale: signedIn });
  const renamed = { ...signedIn, Self: { DNSName: "room.example.ts.net." }, CertDomains: ["room.example.ts.net"] };
  const again = onANewMac({ tailscale: renamed, before: first.conf });
  expect(again.conf).toBe(first.conf.replaceAll("anas-mac", "room"));
  expect(again.conf).not.toBe(first.conf);
  expect(onANewMac({ tailscale: renamed, before: first.conf, lived: true }).conf).toBe(first.conf);
}, 30_000);
