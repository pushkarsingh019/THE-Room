// Reaching Claude, with something in its place that answers what the test tells it to.
import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import { byKey, Trouble, type Question } from "../../src/server/asks-helper";
import { SHAPE } from "../../src/server/asks-words";

const servers: { stop(now?: boolean): unknown }[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) void s.stop(true);
});
const says = (say = "") => ({ changes: [], later: "", say, look: false });

describe("reaching Claude with a key", () => {
  const q: Question = { rules: "rules", words: "words", shape: SHAPE };
  function api(answer: (body: any, req: Request) => Response | Promise<Response>, model = "claude-opus-5-6", effort?: string) {
    const got: { body: any; headers: Headers }[] = [];
    const s = Bun.serve({
      hostname: "127.0.0.1", // (listening everywhere, it could be given the port of another program that listens only here)
      port: 0,
      async fetch(req) {
        const body = await req.json();
        got.push({ body, headers: req.headers });
        return answer(body, req);
      },
    });
    servers.push(s);
    return { helper: byKey("key-1", { api: `http://127.0.0.1:${s.port}/`, model, effort }), got };
  }
  const fine = (text: string, stop_reason = "end_turn") =>
    Response.json({ stop_reason, content: [{ type: "thinking", thinking: "" }, { type: "text", text }], usage: { input_tokens: 1000, output_tokens: 100, cache_read_input_tokens: 2000, cache_creation_input_tokens: 0 } });
  const why = async (p: Promise<unknown>) => p.then(() => "fine", (e) => (e instanceof Trouble ? e.why : e.name));

  test("one request: the rules, the words, the form of the answer, and nothing to act with", async () => {
    const { helper, got } = api(() => fine(JSON.stringify(says())));
    const r = await helper.ask(q, AbortSignal.timeout(2000));
    expect(r.answer).toEqual(says());
    expect(r).toMatchObject({ read: 3000, wrote: 100 });
    expect(r.cost).toBeCloseTo((1000 * 4 + 2000 * 0.2 + 100 * 20) / 1e6, 8);
    const { body, headers } = got[0]!;
    expect(headers.get("x-api-key")).toBe("key-1");
    expect(headers.get("anthropic-version")).toBe("2023-06-01");
    expect(Object.keys(body).sort()).toEqual(["max_tokens", "messages", "model", "output_config", "system"]);
    expect(body.output_config).toEqual({ effort: "low", format: { type: "json_schema", schema: JSON.parse(JSON.stringify(SHAPE)) } });
  });

  test("the form keeps to what the API knows", () => {
    let may = 0;
    const walk = (s: any): void => {
      for (const k of Object.keys(s)) expect(["type", "properties", "required", "additionalProperties", "items", "anyOf", "enum", "const"]).toContain(k);
      if (s.type === "object") {
        expect(s.additionalProperties).toBe(false);
        may += Object.keys(s.properties).length - s.required.length;
        Object.values(s.properties).forEach(walk);
      }
      if (s.items) walk(s.items);
      s.anyOf?.forEach(walk);
    };
    walk(SHAPE);
    expect(may).toBeLessThanOrEqual(24);
  });

  test("what can go wrong is told apart", async () => {
    const no = (status: number) => () => Response.json({ error: { message: "key-1 is bad" } }, { status });
    expect(await why(api(no(401)).helper.ask(q, AbortSignal.timeout(2000)))).toBe("no such key");
    for (const status of [400, 402, 403, 404]) expect(await why(api(no(status)).helper.ask(q, AbortSignal.timeout(2000)))).toBe("turned away");
    expect(await why(api(no(429)).helper.ask(q, AbortSignal.timeout(2000)))).toBe("busy");
    // (the month is used up: that does not pass in a minute, and Claude says itself when it does)
    const usedUp = () => Response.json({ error: { type: "rate_limit_error", message: "You have reached your API usage limits.", details: { error_code: "enforced_spend_limit_reached" } } }, { status: 429 });
    const e = await api(usedUp).helper.tryKey(AbortSignal.timeout(2000)).catch((e) => e);
    expect([e.why, e.theirs]).toEqual(["turned away", "You have reached your API usage limits."]);
    expect(await why(api(no(529)).helper.ask(q, AbortSignal.timeout(2000)))).toBe("busy");
    expect(await why(api(() => fine("{}", "refusal")).helper.ask(q, AbortSignal.timeout(2000)))).toBe("refused");
    expect(await why(api(() => fine('{"chan', "max_tokens")).helper.ask(q, AbortSignal.timeout(2000)))).toBe("nonsense");
    expect(await why(api(() => fine("", "schema_enforcement_failed")).helper.ask(q, AbortSignal.timeout(2000)))).toBe("nonsense");
    expect(await why(api(() => fine("not json")).helper.ask(q, AbortSignal.timeout(2000)))).toBe("nonsense");
    expect(await why(byKey("key-1", { api: "http://127.0.0.1:9" }).ask(q, AbortSignal.timeout(2000)))).toBe("broken");
    const { helper } = api(no(401));
    // (what Claude says about it is for whoever has just put the key in, and in nothing that is written to the log)
    await helper.ask(q, AbortSignal.timeout(2000)).catch((e) => expect([String(e), e.theirs]).toEqual(["Error: no such key: 401", "key-1 is bad"]));
    expect(await helper.ready()).toBe(false);
  });

  test("a key that is refused is tried again after a while: it can be the line this computer was on", async () => {
    let status = 403;
    const { helper } = api(() => (status === 200 ? fine(JSON.stringify(says("hello"))) : Response.json({}, { status })));
    expect(await helper.ready()).toBe(true);
    expect(await why(helper.ask(q, AbortSignal.timeout(2000)))).toBe("turned away");
    expect(await helper.ready()).toBe(false);
    try {
      setSystemTime(new Date(Date.now() + 9 * 60_000));
      expect(await helper.ready()).toBe(false);
      setSystemTime(new Date(Date.now() + 2 * 60_000));
      expect(await helper.ready()).toBe(true);
    } finally {
      setSystemTime();
    }
    status = 200;
    expect((await helper.ask(q, AbortSignal.timeout(2000))).answer).toEqual(says("hello"));
  });

  test("trying a key asks for a word and no more, of the model the room will ask, and only an answer will do", async () => {
    const { helper, got } = api(() => Response.json({ type: "message", stop_reason: "max_tokens", content: [], usage: { input_tokens: 8, output_tokens: 1 } }));
    await helper.tryKey(AbortSignal.timeout(2000));
    expect(got.map((g) => g.body)).toEqual([{ model: "claude-opus-5-6", max_tokens: 1, messages: [{ role: "user", content: "hello" }], output_config: { effort: "low" } }]);
    expect(got[0]!.headers.get("x-api-key")).toBe("key-1");
    const poor = () => Response.json({ type: "error", error: { type: "billing_error", message: "Your credit balance\nis too low." } }, { status: 402 });
    const e = await api(poor).helper.tryKey(AbortSignal.timeout(2000)).catch((e) => e);
    expect([e.why, e.detail, e.theirs]).toEqual(["turned away", "402", "Your credit balance is too low."]);
    // a hotel's page that says yes to everything is not Claude
    expect(await why(api(() => new Response("<h1>welcome</h1>")).helper.tryKey(AbortSignal.timeout(2000)))).toBe("broken");
  });

  test("another model or more thinking, as the settings say, both when a key is tried and when something is asked", async () => {
    const { helper, got } = api((b) => (b.max_tokens === 1 ? Response.json({ type: "message" }) : fine(JSON.stringify(says()))), "claude-fable-5-2", "high");
    await helper.tryKey(AbortSignal.timeout(2000));
    await helper.ask(q, AbortSignal.timeout(2000));
    expect(got.map((g) => [g.body.model, g.body.output_config.effort])).toEqual([["claude-fable-5-2", "high"], ["claude-fable-5-2", "high"]]);
  });

  test("what a model costs that the room has no price for, it does not know", async () => {
    const r = await api(() => fine(JSON.stringify(says())), "claude-fable-5-2").helper.ask(q, AbortSignal.timeout(2000));
    expect(r).toMatchObject({ read: 3000, wrote: 100 });
    expect("cost" in r).toBe(false);
  });
});
