import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { expect, test } from "bun:test";
// @ts-ignore (a script, without types)
import { line } from "../../scripts/perf/line.mjs";

const mark = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

test("everything comes out of the line as it went in, and in that order", async () => {
  const body = randomBytes(600_000);
  // in many small pieces with a little time between them, the way a busy room sends
  const server = createServer(async (_, res) => {
    for (let i = 0; i < body.length; i += 1500) {
      res.write(body.subarray(i, i + 1500));
      if (i % 4500 === 0) await new Promise((r) => setImmediate(r));
    }
    res.end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const far = await line((server.address() as { port: number }).port, { rtt: 20, mbit: 400 });
  const got = await Promise.all(Array.from({ length: 24 }, async () => mark(new Uint8Array(await (await fetch(`http://127.0.0.1:${far.port}/`)).arrayBuffer()))));
  expect(new Set(got)).toEqual(new Set([mark(body)]));
  await far.close();
  server.close();
}, 20_000);
