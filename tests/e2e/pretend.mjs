// A pretend helper for the browser tests: it stands where Claude's address would be, takes the one key it knows, answers
// what the test tells it to, and remembers what it was sent. Nothing in the tests ever asks the real one.
import { createServer } from "node:http";

const NOTHING = { changes: [], later: "", say: "", look: false };
/** The key it takes. (Put together here, so that nothing that looks for lost keys takes this file for one.) */
export const KEY = ["sk", "ant", "a-pretend-key-for-the-tests"].join("-");

export async function pretendHelper() {
  const asked = [];
  const tried = [];
  let answers = async () => NOTHING;
  let refuses = null;
  let slow = 0;
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const d of req) body += d;
    const q = JSON.parse(body);
    const say = (status, what) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(what));
    };
    const no = refuses ?? (req.headers["x-api-key"] === KEY ? null : { status: 401, message: "invalid x-api-key" });
    const content = q.messages[0].content;
    // somebody has put a key in, and the room asks whether it is one
    if (typeof content === "string") {
      tried.push(req.headers["x-api-key"]);
      await new Promise((r) => setTimeout(r, slow));
    }
    if (no) return say(no.status, { type: "error", error: { type: "error", message: no.message } });
    if (typeof content === "string") return say(200, { type: "message", stop_reason: "max_tokens", content: [], usage: { input_tokens: 8, output_tokens: 1 } });
    const words = content.find((c) => c.type === "text").text;
    // (`words` is all it was told, `wish` only what they typed)
    const one = { words, wish: words.split("Their words, between the lines:")[1], picture: content.some((c) => c.type === "image") };
    asked.push(one);
    const out = await answers(one);
    if (res.destroyed || out === undefined) return;
    const answer = typeof out === "string" ? out : JSON.stringify({ ...NOTHING, ...out });
    if (out?.status) return say(out.status, {});
    say(200, { type: "message", stop_reason: "end_turn", content: [{ type: "text", text: answer }], usage: { input_tokens: 4000, output_tokens: 90 } });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return {
    /** everything it was asked, in order */
    asked,
    /** the keys that were tried, in order */
    tried,
    /** what startServer needs, for a room that asks this one once somebody has put the key in */
    env: { ROOM_HELPER_API: `http://127.0.0.1:${server.address().port}` },
    /** From here on it takes no key at all, and says this. With null it takes the one it knows again. */
    refuse(no) {
      refuses = no;
    },
    /** From here on it takes this long to say whether it knows a key, in milliseconds. */
    dawdle(ms) {
      slow = ms;
    },
    /** From here on it answers with this: an answer, words that are no answer, { status } for a failure, or a function of what was asked. Undefined is never answering. */
    will(a) {
      answers = typeof a === "function" ? async (q) => a(q) : async () => a;
    },
    stop() {
      server.closeAllConnections();
      return new Promise((r) => server.close(r));
    },
  };
}

/** One of the two puts the key in, the way their page does it. */
export async function putKeyIn(server, link, key = KEY) {
  const { headers } = await fetch(link, { redirect: "manual" });
  const res = await fetch(`${server.base}/api/helper`, {
    method: "PUT",
    headers: { origin: server.base, cookie: headers.get("set-cookie").split(";")[0], "content-type": "application/json" },
    body: JSON.stringify({ key }),
  });
  if (!res.ok) throw new Error(`the key was not taken: ${await res.text()}`);
}
