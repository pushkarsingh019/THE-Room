// What the deploy scripts ask Tailscale to offer: the room's two ports and nothing else. Whatever this computer offers there
// besides stays as it is, also when it lies at a port the room would have liked. Tailscale itself is stood in for.
import { expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const script = join(import.meta.dir, "../../scripts/tailscale.sh");
const NAME = "room.example.ts.net";

/** Runs a line of shell that has the script's words, on a computer that offers these already: what it asked for beyond looking. */
function asked(offers: [name: string, port: number, here: string][], line: string) {
  const at = mkdtempSync(join(tmpdir(), "serve-"));
  try {
    const list = offers.map(([name, port, here]) => `https://${name}:${port} (tailnet only)\n|-- / proxy ${here}\n`).join("\n");
    writeFileSync(join(at, "offers"), list || "No serve config\n");
    writeFileSync(join(at, "asked"), "");
    writeFileSync(join(at, "tailscale"), `#!/bin/bash\nif [ "$*" = "serve status" ]; then cat "${at}/offers"; else echo "$*" >> "${at}/asked"; fi\n`);
    chmodSync(join(at, "tailscale"), 0o755);
    const p = Bun.spawnSync(["/bin/bash", "-c", `set -Eeuo pipefail; . "${script}"; TS_NAME=${NAME}; ${line}`], { env: { PATH: `${at}:/usr/bin:/bin`, HOME: at } });
    return { code: p.exitCode, asked: readFileSync(join(at, "asked"), "utf8").trim() };
  } finally {
    rmSync(at, { recursive: true, force: true });
  }
}

test("a port nobody has is led to the room, and one that leads there already is left alone", () => {
  expect(asked([], "serve 8445 4477").asked).toBe("serve --bg --https=8445 http://127.0.0.1:4477");
  expect(asked([[NAME, 8445, "http://127.0.0.1:4477"]], "serve 8445 4477 4477").asked).toBe("");
  // (one of the computer's older name opens nothing any more, and 84450 is another port than 8445)
  expect(asked([["laptop.example.ts.net", 8445, "http://127.0.0.1:4477"], [NAME, 84450, "http://127.0.0.1:1"]], "serve 8445 4477").asked).toContain("--https=8445");
});

test("when the room has another port on this computer, it is led there; what is somebody else's stays", () => {
  expect(asked([[NAME, 8445, "http://127.0.0.1:4477"]], "serve 8445 4577 4477").asked).toBe("serve --bg --https=8445 http://127.0.0.1:4577");
  expect(asked([[NAME, 8445, "http://127.0.0.1:3000"]], "serve 8445 4577 4477").asked).toBe("");
  expect(asked([[NAME, 8445, "http://127.0.0.1:44770"]], "serve 8445 4577 4477").asked).toBe("");
});

test("it can say where a port leads", () => {
  const offers: Parameters<typeof asked>[0] = [[NAME, 8445, "http://127.0.0.1:4477"], [NAME, 8446, "http://127.0.0.1:4478"]];
  for (const [line, code] of [["serving 8445", 0], ["serving 8445 4477", 0], ["serving 8445 4478", 1], ["serving 8446 4478", 0], ["serving 443", 1]] as const) expect([line, asked(offers, line).code]).toEqual([line, code]);
});
