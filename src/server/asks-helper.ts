// Reaching Claude, who carries out what is asked for while decorating. The only way there is an API key that one of the two
// has put in (see asks-key.ts). A subscription would not do: it is meant for the one person it belongs to, and here two ask.
//
// It is given words and gives back an answer in one fixed form, and that is all: it has no tools, no files, no network and
// no shell, it knows of earlier asks only what the room tells it, and nothing it says is ever run. What the room then does
// with the answer is in asks-check.ts.
import { sentence } from "./asks-check";

export interface Question {
  /** how the room works: always the same */
  rules: string;
  /** the room now, and the ask */
  words: string;
  /** the form the answer has to have */
  shape: object;
  /** the picture that was pressed on, as a small JPEG in base64, when it cannot be done without */
  picture?: string;
}

/** For the log: how much it read and wrote, and what that costs in dollars, if anybody knows. */
export interface Spent {
  read: number;
  wrote: number;
  cost?: number;
}

export interface Reply extends Spent {
  answer: unknown;
  model: string;
}

export interface Helper {
  /** which model: for the log */
  readonly what?: string;
  /** can it be asked anything at all? Looked at afresh each time. */
  ready(): Promise<boolean>;
  /** Does Claude take the key, and is there something behind it to pay with? Fails with a `Trouble` when not. */
  tryKey(stop: AbortSignal): Promise<void>;
  /** Fails with a `Trouble` when no answer came. */
  ask(q: Question, stop: AbortSignal): Promise<Reply>;
}

/**
 * Why there is no answer: Claude does not know the key, turned the question away (most likely there is nothing left to pay
 * with), is busy, would not, answered something that is no answer, or cannot be reached.
 */
export class Trouble extends Error {
  constructor(
    readonly why: "no such key" | "turned away" | "busy" | "refused" | "nonsense" | "broken",
    /** only ever a number or a word of our own: never what they wrote, and never a key */
    readonly detail = "",
    /** what it cost all the same, when that is known */
    readonly spent?: Spent,
    /** what Claude's own side says about it, for whoever has just put the key in. (Not for the log.) */
    readonly theirs = "",
  ) {
    super(detail ? `${why}: ${detail}` : why);
  }
}

export interface HelperSettings {
  /** where the API is, for tests */
  api?: string;
  model?: string;
  effort?: string;
}

/**
 * Of those tried on fifty asks (`bun scripts/try-asks.ts`) this one placed things best, said it best, was not talked
 * into anything by a note, and at this effort was no slower than the smaller ones. It costs about two cents an ask.
 */
export const MODEL = "claude-opus-5-6";
export const EFFORT = "low";

/** Dollars for a million tokens: read, written, and read again from what it still had in mind. */
const PRICES: Record<string, [number, number, number]> = {
  "claude-opus-5-6": [4, 20, 0.2],
  "claude-sonnet-5-6": [2, 10, 0.1],
  "claude-haiku-5-5": [0.1, 0.5, 0.01],
};

const count = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
/** One of the short words the API uses to say how something went, or "" if it is anything else. */
const aWord = (v: unknown) => (typeof v === "string" && /^[a-z_]{1,40}$/.test(v) ? v : "");
/** After its key was refused, it is not asked again for this long. (It can be the line this computer is on, and pass.) */
const REFUSED = 10 * 60_000;

/**
 * The helper that goes by this key. One plain request, without Anthropic's library: what is put on this computer is the
 * room's own source and nothing else, and this is all the library would do for it.
 */
export function byKey(key: string, { api, model: wanted, effort }: HelperSettings = {}): Helper {
  const model = wanted || MODEL;
  let refusedAt = -Infinity;

  async function post(body: object, stop: AbortSignal): Promise<any> {
    let res: Response;
    try {
      res = await fetch(`${(api || "https://api.anthropic.com").replace(/\/$/, "")}/v1/messages`, {
        method: "POST",
        signal: stop,
        headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
        body: JSON.stringify({ model, ...body }),
      });
    } catch (e) {
      if (stop.aborted) throw e;
      throw new Trouble("broken", "no connection");
    }
    const said: any = await res.json().catch(() => null);
    if (res.ok) return said;
    if (res.status === 401 || res.status === 403) refusedAt = Date.now();
    // (a 429 is a rush that passes, unless it says that the account has used up its month)
    const rush = res.status === 429 && said?.error?.details?.error_code !== "enforced_spend_limit_reached";
    const why = res.status === 401 ? "no such key" : rush || res.status >= 500 ? "busy" : "turned away";
    throw new Trouble(why, String(res.status), undefined, sentence(said?.error?.message));
  }

  return {
    what: model,
    ready: async () => Date.now() - refusedAt > REFUSED,
    async tryKey(stop) {
      // (whether there is anything behind it to pay with only shows when something is asked. This is as little as can be:
      // a word there and a word back, for less than a hundredth of a cent. It is told how much to think, as with an ask:
      // if the settings say something that Claude does not know, this is where it can tell them so)
      const m = await post({ max_tokens: 1, messages: [{ role: "user", content: "hello" }], output_config: { effort: effort || EFFORT } }, stop);
      if (m?.type !== "message") throw new Trouble("broken", "not an answer"); // (something else on the way there said that all is well)
    },
    async ask(q, stop) {
      const content = [
        ...(q.picture ? [{ type: "image", source: { type: "base64", media_type: "image/jpeg", data: q.picture } }] : []),
        { type: "text", text: q.words },
      ];
      const m = await post(
        {
          max_tokens: 8000, // (its thinking counts towards this too)
          // the rules are the same every time: asked twice within a few minutes, it need not read them again
          system: [{ type: "text", text: q.rules, cache_control: { type: "ephemeral" } }],
          messages: [{ role: "user", content }],
          output_config: { effort: effort || EFFORT, format: { type: "json_schema", schema: q.shape } },
        },
        stop,
      );
      const u = m?.usage ?? {};
      const [fresh, kept, again, wrote] = [count(u.input_tokens), count(u.cache_creation_input_tokens), count(u.cache_read_input_tokens), count(u.output_tokens)];
      const [inn, out, cached] = PRICES[model] ?? [];
      const spent: Spent = { read: fresh + kept + again, wrote, ...(inn && out && cached ? { cost: (fresh * inn + kept * inn * 1.25 + again * cached + wrote * out) / 1e6 } : {}) };
      if (m?.stop_reason === "refusal") throw new Trouble("refused", "", spent);
      if (m?.stop_reason !== "end_turn" || !Array.isArray(m.content)) throw new Trouble("nonsense", aWord(m?.stop_reason) || "not an answer", spent);
      try {
        return { answer: JSON.parse(String(m.content.findLast((b: any) => b?.type === "text")?.text)), model, ...spent };
      } catch {
        throw new Trouble("nonsense", "not JSON", spent);
      }
    },
  };
}
