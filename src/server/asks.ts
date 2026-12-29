// What the two of them ask for while decorating: it is written down, given to the helper, checked, done in front of
// both, and can be taken back by either. Everything goes in the name of whoever asked.
import { join } from "node:path";
import { ASK_ID, ASK_WORDS, hangs, type Ask, type AskToClient, type AskToServer } from "../shared/asks";
import { ROOM_H, ROOM_W, type Doc, type Op, type UserId } from "../shared/doc";
import type { ToServer } from "../shared/protocol";
import { MOST_CHANGES, readAnswer, takeBack, turnInto, whatChanged, type Answer, type Changed } from "./asks-check";
import { Trouble, type Helper, type Spent } from "./asks-helper";
import { couldBeKey, keepKey, readKey, type Key } from "./asks-key";
import { asAsk, FORGOTTEN, forgetInAsks, leftInAsks, toKeep, type AskRow } from "./asks-table";
import { realIds, RULES, SHAPE, tell, type Around, type Just } from "./asks-words";
import { toJpeg } from "./pictures";
import type { Store } from "./store";

export interface AsksIn {
  store: Store;
  /** the helper that goes by a key which one of them has put in: without a key there is none */
  helper(key: string): Helper;
  /** how often the helper may be asked in a day, by the two of them together */
  aDay: number;
  /** how long one answer may take, in milliseconds */
  patience: number;
  doc(): Doc | null;
  around(): Around;
  /** Change the room, all of it at once or not at all, and keep it together with what `also` writes. False if it could not be kept. */
  change(by: UserId, ops: Op[], also: (before: Doc, after: Doc) => void): boolean;
  tell(msg: AskToClient): void;
  log(...a: any[]): void;
  now(): number;
}

// What the tag says when it is not the helper who speaks.
const SAYS = {
  nobody: "nobody is there to help just now. by hand you can still change everything.",
  noSuchKey: "claude does not take the key any more. by hand you can still change everything.",
  turnedAway: "claude turned that away. is there anything left behind the key to pay with? by hand you can still change everything.",
  away: "the helper cannot be reached just now. ask again in a few minutes?",
  slow: "that took too long, so nothing was changed. ask again?",
  nonsense: "that came out as nonsense, so nothing was changed. try saying it another way?",
  tooMuch: "that would have been too many changes at once, so nothing was changed. one thing at a time?",
  refused: "the helper would rather not do that one. ask for something else?",
  notAllowed: "that is not something the helper can do here. try saying it another way?",
  partly: "not all of it could be done.",
  already: "it is like that already.",
  late: "one of you changed it in the meantime, so it stays as you put it.",
  gone: "that was taken away in the meantime.",
  notKept: "the room could not keep that just now, so nothing was changed. ask again in a while?",
  notUndone: "the room could not keep that just now, so it is still as it was. try again in a while?",
  interrupted: "the room was away for a moment while this was being done. ask again?",
  today: "that was all the asking for today. by hand you can still change everything.",
  keptSome: "some of it had been changed since, and stays.",
  keptAll: "it has been changed since, so it stays as it is now.",
};
// And what whoever has just put a key in is told, when it is of no use.
const KEY_SAYS = {
  none: "that does not look like a key. it is one long word that begins with sk-ant-",
  unknown: "claude does not know this key. is all of it there?",
  busy: "claude is too busy to look at it just now. try again in a minute?",
  away: "the room cannot reach claude just now. try again in a minute?",
  notKept: "claude takes this key, but the room could not keep it just now. try again in a while?",
  notGone: "the room could not throw the key away just now. try again in a while?",
  theirs: (words: string) => `claude knows this key, but says: ${words}`,
};

/** Asked before the room was last closed: it is taken up again if that was only just now. */
const STILL_WANTED = 10 * 60_000;
/** How often the same ask is taken up again after the room was closed while it was being done. */
const TRIES = 2;
/** A picture as the helper gets it: enough to see its colours and what is on it. */
const PICTURE_SIDE = 768;
/** For so long it is not looked again who is there to help. (Nobody looks at all until one of them decorates or asks.) */
const LOOKED = 60_000;
/** How often it is looked whether something has been ticked off the list, which another program does. */
const LIST_AGAIN = 60_000;
/** How long ago something may have been asked for the next ask to go on from it. */
const JUST = 10 * 60_000;
/** How long Claude may take to say whether it knows a key (and never longer than an answer may). */
const TRY_FOR = 20_000;

/** It ends here, and this is what the tag says. */
class Stop extends Error {
  constructor(
    readonly why: string,
    readonly say: string,
  ) {
    super(why);
  }
}

export function keepAsks(at: AsksIn) {
  const { store } = at;
  const db = store.db;
  let key = readKey(store.dir);
  let helper = key && at.helper(key.key);
  let ready = false;
  /** whether anybody has looked for the helper yet: what is asked before that waits for the answer */
  let looked = !helper;
  let closed = false;
  /** what is being done for each of them right now: one thing at a time */
  const busy = new Map<UserId, { id: string; stop: AbortController }>();

  /**
   * What became of an ask and could not be written down, because there is no space left to save in. Both are told all the
   * same, it is not taken up again, and it is written as soon as that is possible.
   */
  const unwritten = new Map<string, { ask: Ask; down: boolean; write(): void }>();

  const one = (id: string) => db.query<AskRow, [string]>("SELECT * FROM asks WHERE id = ?").get(id);
  /** Everything between these is written, or none of it. */
  const together = (write: () => void) => db.transaction(write)();
  const show = (ask: Ask, down = false) => at.tell({ t: "ask", ask, ...(down ? { down } : {}) });

  /** Write down what became of an ask, and show it to both. */
  function settle(ask: Ask, write: () => void, down = false) {
    const before = unwritten.get(ask.id);
    const all = () => {
      before?.write();
      write();
    };
    try {
      together(all);
      unwritten.delete(ask.id);
    } catch (e) {
      at.log("helper:", ask.id, "could not be written down:", (e as any)?.code ?? (e as Error)?.name);
      unwritten.set(ask.id, { ask, down: down || !!before?.down, write: all });
    }
    show(ask, down);
  }
  function catchUp() {
    for (const [id, w] of unwritten) {
      try {
        together(w.write);
        unwritten.delete(id);
      } catch {
        return; // (another time)
      }
    }
  }
  const midnight = () => new Date(at.now()).setHours(0, 0, 0, 0);
  /** how often the helper has been asked today */
  const today = () => db.query<{ n: number }, [number]>("SELECT COALESCE(SUM(tries), 0) AS n FROM asks WHERE at >= ?").get(midnight())!.n;

  /**
   * What was asked and dealt with a moment ago, in their own words. (What the helper said to it may tell of a note, and
   * stays here.) Something they thought better of before the helper got to it was never told to anybody, and is not now;
   * nor is what has been erased since.
   */
  const justBefore = (row: AskRow): Just[] =>
    db
      .query<AskRow, [number, string, string]>("SELECT * FROM asks WHERE at > ? AND id != ? AND words != ? AND state != 'waiting' AND tries > 0 AND (down IS NULL OR down > done_at) ORDER BY done_at DESC LIMIT 2")
      .all(at.now() - JUST, row.id, FORGOTTEN)
      .reverse()
      .map((r) => ({ by: r.by_user, text: r.words, state: r.state }));

  function end(id: string, state: "done" | "coming" | "cannot", say: string, later = "", changed: Changed | null = null) {
    db.query("UPDATE asks SET state = ?, say = ?, later = ?, changed = ?, done_at = ? WHERE id = ?").run(state, say, later, toKeep(changed), at.now(), id);
  }

  // ---------------------------------------------------------------- is anybody there?

  let looking = false;
  let lookedAt = -Infinity;
  /** Look, and tell both when it is not as it was. Only when somebody is about to ask: never by itself, now and then. */
  async function lookWho() {
    const who = helper;
    if (!who || looking) return;
    looking = true;
    const now = await who.ready().catch(() => false);
    looking = false;
    if (closed || who !== helper) return; // (it goes by another key by now, or by none)
    lookedAt = at.now();
    const news = !looked || now !== ready;
    looked = true;
    ready = now;
    if (news) {
      at.log(`helper: ${now ? `there (${who.what ?? "?"}), up to ${at.aDay} asks a day` : "its key is not taken"}`);
      tellWho();
    }
    next("a");
    next("b");
  }
  const tellWho = () => at.tell({ t: "helper", ready, of: key?.by ?? null });
  /** (Somebody who goes in and out of decorating need not be the cause of ten looks.) */
  const lookedJustNow = () => Math.abs(at.now() - lookedAt) < LOOKED;

  /** From now on the helper goes by this key, or there is none any more, and what it was doing just now is not done. */
  function goBy(k: Key | null) {
    keepKey(store.dir, k);
    key = k;
    helper = k && at.helper(k.key);
    ready = !!helper;
    looked = true;
    lookedAt = at.now();
    tellWho();
    if (!helper) for (const b of busy.values()) b.stop.abort();
    next("a");
    next("b");
  }

  /** One of them puts in a key. It is only kept when Claude takes it; if not, this gives back what to tell them. */
  async function putKey(user: UserId, words: unknown): Promise<string | null> {
    const k = typeof words === "string" ? words.trim() : "";
    if (!couldBeKey(k)) return KEY_SAYS.none;
    try {
      await at.helper(k).tryKey(AbortSignal.timeout(Math.min(TRY_FOR, at.patience)));
    } catch (e) {
      const why = e instanceof Trouble ? e.why : "broken";
      at.log("helper: a key was not taken:", e instanceof Trouble ? e.message : "no answer");
      if (why === "no such key") return KEY_SAYS.unknown;
      if (why === "busy") return KEY_SAYS.busy;
      return why === "turned away" && (e as Trouble).theirs ? KEY_SAYS.theirs((e as Trouble).theirs) : KEY_SAYS.away;
    }
    if (closed) return KEY_SAYS.away;
    try {
      goBy({ key: k, by: user });
    } catch (e) {
      at.log("helper: its key could not be kept:", (e as any)?.code ?? (e as Error)?.name);
      return KEY_SAYS.notKept;
    }
    at.log(`helper: ${user} has put in a key: up to ${at.aDay} asks a day`);
    return null;
  }

  // what has been ticked off the list says so in the room, also to whoever is in it right now
  const heardOf = new Set<string>();
  const listing = setInterval(() => {
    catchUp();
    for (const row of db.query<AskRow, [number]>("SELECT * FROM asks WHERE built > ? AND down IS NULL").all(at.now() - 5 * LIST_AGAIN)) {
      if (!heardOf.has(row.id)) show(asAsk(row));
      heardOf.add(row.id);
    }
  }, Math.min(LIST_AGAIN, at.patience));

  // ---------------------------------------------------------------- doing it

  /** The next thing this person is waiting for, if nothing is being done for them already. */
  function next(user: UserId) {
    if (closed || !looked || busy.has(user)) return;
    const row = db
      .query<AskRow, [UserId]>("SELECT * FROM asks WHERE by_user = ? AND state = 'waiting' AND down IS NULL ORDER BY at, rowid")
      .all(user)
      .find((r) => !unwritten.has(r.id));
    if (!row) return;
    const stop = new AbortController();
    busy.set(user, { id: row.id, stop });
    void work(row, stop)
      .catch((e) => {
        // (nothing below should throw. If it does, the tag must not wait for ever)
        if (closed) return;
        at.log("helper:", row.id, "went wrong", e);
        finish(row, "cannot", SAYS.nonsense);
      })
      .finally(() => {
        busy.delete(user);
        next(user);
      });
  }

  async function work(row: AskRow, stop: AbortController) {
    const doc = at.doc();
    const who = helper;
    if (!doc || !who || !ready) return finish(row, "cannot", SAYS.nobody);
    const started = performance.now();
    const tally = { asked: 0, answered: 0, priced: 0, read: 0, wrote: 0, cost: 0 };
    const count = (s: Spent) => {
      tally.answered += 1;
      tally.read += s.read;
      tally.wrote += s.wrote;
      if (s.cost === undefined) return;
      tally.priced += 1;
      tally.cost += s.cost;
    };
    const timer = setTimeout(() => stop.abort(), at.patience);
    let outcome = "";
    const isDown = () => !!one(row.id)?.down || !!unwritten.get(row.id)?.down;
    try {
      /** One question to the helper about the room as it is, with or without the picture they pressed on. */
      const put = async (picture?: string) => {
        const seen = at.doc()!;
        // (what they have taken out of the room since is not told of any more)
        if (goneFrom(seen, row)) throw new Stop("gone", SAYS.gone);
        if (today() >= at.aDay) throw new Stop("no more today", SAYS.today);
        try {
          db.query("UPDATE asks SET tries = tries + 1 WHERE id = ?").run(row.id);
        } catch {
          throw new Stop("not kept", SAYS.notKept); // nothing it could change would be kept either
        }
        tally.asked += 1;
        const told = tell(seen, { by: row.by_user, text: row.words, x: row.x, y: row.y, about: row.about, free: !!row.free }, at.around(), !!picture, justBefore(row));
        const reply = await orStop(who.ask({ rules: RULES, words: told.text, shape: SHAPE, picture }, stop.signal), stop.signal);
        count(reply);
        const raw = reply.answer as any;
        const answer = readAnswer(raw && typeof raw === "object" ? { ...raw, changes: realIds(raw.changes, told.ids) } : raw, told.text);
        if (!answer) throw new Trouble("nonsense");
        return { seen, answer };
      };
      let got = await put();
      // Only now does it see a picture, only the one that was pressed on, and only because it cannot be done otherwise.
      if (got.answer.look && row.about) {
        const picture = await pictureOf(at.doc()!, row.about);
        if (picture) got = await put(picture);
      }
      if (closed || isDown()) return;
      outcome = carryOut(row, got.answer, got.seen);
    } catch (e) {
      if (e instanceof Trouble && e.spent) count(e.spent);
      if (closed || isDown()) return;
      if (e instanceof Stop) {
        outcome = e.why;
        return void finish(row, "cannot", e.say);
      }
      const why = stop.signal.aborted ? (helper ? "slow" : "nobody") : e instanceof Trouble ? e.why : "broken";
      outcome = [why, e instanceof Trouble ? e.detail : why === "broken" ? (e as Error)?.name : ""].filter(Boolean).join(": ");
      // (it may be no use to ask it anything else. If so the slip says the same as the tray: that the key is not taken)
      if (why === "no such key" || why === "turned away") await lookWho();
      const turnedAway = ready ? SAYS.turnedAway : SAYS.noSuchKey;
      finish(row, "cannot", { nobody: SAYS.nobody, slow: SAYS.slow, "no such key": SAYS.noSuchKey, "turned away": turnedAway, busy: SAYS.away, refused: SAYS.refused, nonsense: SAYS.nonsense, broken: SAYS.away }[why]);
    } finally {
      clearTimeout(timer);
      if (!closed && tally.asked) {
        const used = tally.answered ? `${tally.read} tokens read, ${tally.wrote} written, ` : "";
        const cost = [tally.priced && `$${tally.cost.toFixed(4)}`, tally.priced < tally.asked && "no word of what it cost"].filter(Boolean).join(" and ");
        at.log(`helper: ${row.id} ${outcome || "taken down"}, ${((performance.now() - started) / 1000).toFixed(1)} s, ${used}${cost}; ${today()} of ${at.aDay} today`);
      }
    }
  }

  function finish(row: AskRow, state: "coming" | "cannot", say: string, later = ""): string {
    const doc = at.doc();
    const about = doc && goneFrom(doc, row) ? null : row.about;
    settle(asAsk({ ...row, about, state, say, later, changed: null, done_at: at.now() }), () => {
      end(row.id, state, say, later);
      if (about !== row.about) db.query("UPDATE asks SET about = NULL WHERE id = ?").run(row.id);
    });
    return state;
  }

  /** What it was pinned to has been erased for good since. */
  const goneFrom = (doc: Doc, row: AskRow) => !!row.about && !Object.hasOwn(doc.objects, row.about);

  /** The answer is there: check it, and do what is left of it in one go. */
  function carryOut(row: AskRow, answer: Answer, seen: Doc): string {
    const doc = at.doc()!;
    // erased means erased: nothing of the answer is done or kept, since it may tell of what was in it
    if (goneFrom(doc, row)) return finish(row, "cannot", SAYS.gone);
    if (answer.changes.length > MOST_CHANGES) return finish(row, "cannot", SAYS.tooMuch);
    const { ops, refused, late } = turnInto(doc, seen, answer, { by: row.by_user, about: row.about }, at.around().activities, at.now());
    if (ops.length) {
      const say = refused ? SAYS.partly : late ? answer.say || SAYS.late : answer.say;
      const kept = at.change(row.by_user, ops, (before, after) => end(row.id, "done", say, answer.later, whatChanged(before, after)));
      if (!kept) return finish(row, "cannot", SAYS.notKept);
      show(asAsk(one(row.id)!));
      return `done, ${ops.length} change${ops.length === 1 ? "" : "s"}${refused ? `, ${refused} not allowed` : ""}`;
    }
    if (answer.later && !answer.changes.length) return finish(row, "coming", answer.say, answer.later);
    if (late) return finish(row, "cannot", SAYS.late, answer.later);
    if (refused) return finish(row, "cannot", SAYS.notAllowed, answer.later);
    return finish(row, "cannot", answer.say || (answer.changes.length ? SAYS.already : SAYS.nonsense), answer.later);
  }

  async function pictureOf(doc: Doc, id: string): Promise<string | undefined> {
    const o = doc.objects[id];
    if (o?.type !== "photo") return;
    const name = String(o.props.asset);
    const file = Bun.file(join(store.assetsDir, name));
    if (!(await file.exists())) return;
    const small = await toJpeg(await file.bytes(), name.split(".").pop()!, undefined, PICTURE_SIDE);
    return small ? Buffer.from(small).toString("base64") : undefined;
  }

  // ---------------------------------------------------------------- what the two of them can do

  function ask(user: UserId, msg: Extract<AskToServer, { t: "ask" }>) {
    const doc = at.doc();
    const text = typeof msg.text === "string" ? msg.text.replace(/\r\n?/g, "\n").trim().slice(0, ASK_WORDS) : "";
    const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
    if (!doc || typeof msg.id !== "string" || !ASK_ID.test(msg.id) || !text || !num(msg.x) || !num(msg.y)) return;
    // sent twice because the line dropped: it is the same one, and stays down if it was taken down meanwhile
    const same = unwritten.get(msg.id) ?? null;
    const row = same ? null : one(msg.id);
    if (same) return show(same.ask, same.down);
    if (row) return show(asAsk(row), !!row.down);
    const o = typeof msg.about === "string" && Object.hasOwn(doc.objects, msg.about) ? doc.objects[msg.about]! : null;
    const spot = { x: Math.min(ROOM_W, Math.max(0, Math.round(msg.x))), y: Math.min(ROOM_H, Math.max(0, Math.round(msg.y))) };
    const now = at.now();
    const about = o && !o.boxed ? o.id : null;
    const free = msg.free === true && !o ? 1 : 0;
    const write = () => void db.query("INSERT INTO asks (id, by_user, at, words, x, y, about, free, state) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'waiting')").run(msg.id, user, now, text, spot.x, spot.y, about, free);
    const fresh = { id: msg.id, by_user: user, at: now, words: text, ...spot, about, free, state: "waiting", say: "", later: "", done_at: null, changed: null, tries: 0, down: null, built: null } satisfies AskRow;
    // (nobody was there when it was last looked, which may be a while ago)
    if (helper && !ready && !lookedJustNow()) looked = false;
    const no = looked && !ready ? SAYS.nobody : null;
    try {
      write();
    } catch {
      // it cannot even be written down that it was asked
      return settle(asAsk({ ...fresh, state: "cannot", say: no ?? SAYS.notKept, done_at: now }), () => {
        write();
        end(msg.id, "cannot", no ?? SAYS.notKept);
      });
    }
    if (no) return void finish(fresh, "cannot", no);
    show(asAsk(fresh));
    if (looked) next(user);
    else void lookWho();
  }

  /** Either of them can take back what was done, as far as it is still as the helper left it. */
  function undo(user: UserId, id: unknown) {
    const row = typeof id === "string" ? one(id) : null;
    const doc = at.doc();
    if (!row || !doc || row.state !== "done") return;
    // (what it changed has been erased since, and somebody has not heard)
    if (!asAsk(row).back) return show(asAsk(row), !!row.down);
    const { ops, kept } = takeBack(doc, JSON.parse(row.changed!));
    // When there is nothing to take back any more, nothing has been undone. (It can still be, once what came after it is.)
    const how = !ops.length && kept
      ? () => void db.query("UPDATE asks SET say = ? WHERE id = ?").run(SAYS.keptAll, row.id)
      : () => void db.query("UPDATE asks SET state = 'undone', say = ?, done_at = ? WHERE id = ?").run(kept ? SAYS.keptSome : "", at.now(), row.id);
    show(at.change(user, ops, how) ? asAsk(one(row.id)!) : { ...asAsk(row), say: SAYS.notUndone });
  }

  /** Take a tag down. What was asked stays in the history, and on the list if it is there; what was not done yet is not done. */
  function down(id: unknown) {
    if (typeof id !== "string") return;
    const row = one(id);
    const ask = unwritten.get(id)?.ask ?? (row && asAsk(row));
    if (!ask) return;
    if (row?.down) return show(ask, true); // (it is down already, and somebody has not heard)
    const now = at.now();
    settle(ask.state === "waiting" ? { ...ask, state: "cannot", then: now } : ask, () => {
      if (ask.state === "waiting") end(id, "cannot", "");
      db.query("UPDATE asks SET down = ? WHERE id = ?").run(now, id);
    }, true);
    for (const b of busy.values()) if (b.id === id) b.stop.abort();
  }

  // whatever was being done when the room was last closed
  for (const row of db.query<AskRow, []>("SELECT * FROM asks WHERE state = 'waiting'").all()) {
    if (!helper || row.tries >= TRIES || at.now() - row.at > STILL_WANTED) finish(row, "cannot", SAYS.interrupted);
  }
  // Something may have been erased while an older release was running, which does not know that asks tell of it too.
  try {
    const left = at.doc() ? leftInAsks(db, at.doc()!.objects) : [];
    if (left.length) {
      together(() => {
        forgetInAsks(db, left.map((l) => l.id));
        for (const l of left) db.query("INSERT OR REPLACE INTO to_forget (id, since) VALUES (?, ?)").run(l.id, l.since);
      });
      setTimeout(() => void store.forgetErased(), 0);
    }
  } catch (e) {
    at.log("helper: what was erased could not be forgotten yet:", (e as any)?.code ?? (e as Error)?.name); // (when the room is next opened)
  }
  // What was still being asked for when the room was closed goes on. Otherwise nobody is looked for until somebody asks.
  if (db.query("SELECT 1 FROM asks WHERE state = 'waiting' AND down IS NULL").get()) void lookWho();
  else at.log(`helper: ${helper ? `${helper.what ?? "?"}, looked for when one of them decorates` : "none, until one of them puts in a key"}`);

  return {
    /** is there a helper that can be asked? Undefined while nobody has looked yet. */
    get ready(): boolean | undefined {
      return looked ? ready : undefined;
    },
    /** whose key it goes by, if there is one */
    get of(): UserId | null {
      return key?.by ?? null;
    },
    putKey,
    /**
     * Either of them can take the key out again. It is gone then, and has to be brought along to be put in once more. This
     * gives back what to tell them when it could not be done.
     */
    takeKey(user: UserId): string | null {
      if (!key) return null; // (the other one was quicker)
      try {
        goBy(null);
      } catch (e) {
        at.log("helper: its key could not be thrown away:", (e as any)?.code ?? (e as Error)?.name);
        return KEY_SAYS.notGone;
      }
      at.log(`helper: ${user} has taken the key out`);
      return null;
    },
    /** the tags that hang in the room now */
    shown(): Ask[] {
      const rows = db.query<AskRow, [number]>("SELECT * FROM asks WHERE down IS NULL AND (done_at IS NULL OR state = 'coming' OR done_at > ?) ORDER BY at DESC, rowid DESC LIMIT 100").all(at.now() - 24 * 60 * 60_000);
      return rows
        .reverse()
        .filter((r) => !unwritten.get(r.id)?.down)
        .map((r) => unwritten.get(r.id)?.ask ?? asAsk(r))
        .filter((a) => hangs(a, at.now()));
    },
    /** Something was erased for good, and with it what the tags said of it: both are to see that. */
    tellAgain() {
      for (const a of this.shown()) show(a);
    },
    /** something a browser sent; true if it was about asking */
    heard(user: UserId, msg: ToServer): boolean {
      if (unwritten.size) catchUp();
      if (msg.t === "ask") ask(user, msg);
      else if (msg.t === "ask-undo") undo(user, msg.id);
      else if (msg.t === "ask-down") down(msg.id);
      else if (msg.t === "ask-who") void (lookedJustNow() || lookWho());
      else return false;
      return true;
    },
    stop() {
      closed = true;
      clearInterval(listing);
      catchUp();
      for (const b of busy.values()) b.stop.abort();
    },
  };
}

/** A helper that does not notice it was told to stop is not waited for. */
function orStop<T>(p: Promise<T>, stop: AbortSignal): Promise<T> {
  return new Promise((done, fail) => {
    const off = () => fail(new Error("stopped"));
    if (stop.aborted) off();
    stop.addEventListener("abort", off, { once: true });
    p.then(done, fail).finally(() => stop.removeEventListener("abort", off));
  });
}
