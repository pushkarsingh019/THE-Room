// Where what was asked for is kept: a table of its own beside the room. An older release does not know it and leaves it alone.
import type { Database } from "bun:sqlite";
import type { Ask, AskState } from "../shared/asks";
import type { UserId } from "../shared/doc";
import type { Changed } from "./asks-check";

export const ASKS_TABLE = `
  CREATE TABLE IF NOT EXISTS asks (
    id TEXT PRIMARY KEY,
    by_user TEXT NOT NULL,
    at INTEGER NOT NULL,
    words TEXT NOT NULL,
    x REAL NOT NULL,
    y REAL NOT NULL,
    about TEXT,
    free INTEGER NOT NULL DEFAULT 0,
    state TEXT NOT NULL,
    say TEXT NOT NULL DEFAULT '',
    later TEXT NOT NULL DEFAULT '',
    done_at INTEGER,
    changed TEXT,
    tries INTEGER NOT NULL DEFAULT 0,
    down INTEGER,
    built INTEGER
  );
  CREATE INDEX IF NOT EXISTS asks_at ON asks (at);
`;

export interface AskRow {
  id: string;
  by_user: UserId;
  at: number;
  words: string;
  x: number;
  y: number;
  about: string | null;
  /** 1 when no spot was pressed */
  free: number;
  state: AskState;
  say: string;
  /** what would have to be built for it, for the list */
  later: string;
  done_at: number | null;
  /** what the helper changed, and how it was (see Changed), as JSON */
  changed: string | null;
  /** how many times the helper was asked, for the day's count and so that nothing is tried without end */
  tries: number;
  /** when its tag was taken down by hand */
  down: number | null;
  /** when it was ticked off the list */
  built: number | null;
}

export const asAsk = (r: AskRow): Ask => {
  // what it changed, when that can still be taken back
  const c: Changed | null = r.changed && r.state === "done" ? JSON.parse(r.changed) : null;
  const back = !!c && !c.spent;
  const on = back ? Object.keys(c.things) : [];
  return {
    id: r.id,
    by: r.by_user,
    at: r.at,
    text: r.words,
    x: r.x,
    y: r.y,
    about: r.about,
    ...(r.free ? { free: true } : {}),
    state: r.state,
    say: r.say,
    ...(r.later && !r.built && r.state !== "coming" ? { later: true } : {}),
    ...(back ? { back } : {}),
    ...(on.length ? { on } : {}),
    then: r.done_at,
  };
};

const hasTable = (db: Database) => !!db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'asks'").get();

/** What was changed, as it is kept: nothing at all when there is nothing in it that could be taken back. */
export const toKeep = (c: Changed | null): string | null => (c && (Object.keys(c.things).length || c.look || c.name) ? JSON.stringify(c) : null);

/** In place of what the helper put on the list, or of what they asked, when the thing it tells of is gone. */
export const FORGOTTEN = "(it was about something that has been erased since)";

/**
 * A thing was erased for good: nothing of it stays behind here either. An ask may have kept how a note read before the
 * helper changed it, and what the helper said and put on the list may tell of it. What the two of them asked, in their
 * own words, stays, unless those words are the thing itself: "a note here: the door code is ...", or "change it to ...".
 * One that is still waiting tells of nothing yet, and has to know that what it was about is gone.
 */
export function forgetInAsks(db: Database, ids: string[]): boolean {
  if (!ids.length || !hasTable(db)) return false;
  let changed = false;
  const rows = db.query<Pick<AskRow, "id" | "words" | "about" | "later" | "changed">, []>("SELECT id, words, about, later, changed FROM asks WHERE state != 'waiting' AND (about IS NOT NULL OR changed IS NOT NULL)").all();
  for (const r of rows) {
    const c: Changed | null = r.changed ? JSON.parse(r.changed) : null;
    const held = ids.filter((id) => c && Object.hasOwn(c.things, id));
    const about = !!r.about && ids.includes(r.about);
    if (!held.length && !about) continue;
    // (what was put up and is no furniture has a `place`: a note, most of all)
    const wrote = held.some((id) => (c!.things[id]!.made && c!.things[id]!.place) || c!.things[id]!.props?.text);
    for (const id of held) delete c!.things[id];
    db.query("UPDATE asks SET words = ?, about = ?, say = '', later = ?, changed = ? WHERE id = ?").run(wrote ? FORGOTTEN : r.words, about ? null : r.about, (about || wrote) && r.later ? FORGOTTEN : r.later, toKeep(c), r.id);
    changed = true;
  }
  return changed;
}

/** Things the asks still tell of though they are not in the room any more, and since when: erased while a release was running that knew nothing of asks. */
export function leftInAsks(db: Database, there: Record<string, unknown>): { id: string; since: number }[] {
  const out = new Map<string, number>();
  for (const r of db.query<Pick<AskRow, "at" | "about" | "changed">, []>("SELECT at, about, changed FROM asks WHERE state != 'waiting' AND (about IS NOT NULL OR changed IS NOT NULL) ORDER BY at").all()) {
    const c: Changed | null = r.changed ? JSON.parse(r.changed) : null;
    for (const id of [...(r.about ? [r.about] : []), ...Object.keys(c?.things ?? {})]) if (!Object.hasOwn(there, id) && !out.has(id)) out.set(id, r.at);
  }
  return [...out].map(([id, since]) => ({ id, since }));
}

/** What is waiting to be built, for whoever builds things. Only reads: opens nothing that is not there. */
export function listed(db: Database): AskRow[] {
  return hasTable(db) ? db.query<AskRow, []>("SELECT * FROM asks WHERE later != '' AND built IS NULL ORDER BY at").all() : [];
}

/**
 * Take one off the list, by its number there: it has been built. Its tag says so for a day. What was undone stays undone:
 * that undo is spent. (What it changed is still kept, so that it can be forgotten when something of it is erased.)
 */
export function tickOff(db: Database, number: number, now: number): AskRow | null {
  const row = listed(db)[number - 1];
  if (!row) return null;
  db.query("UPDATE asks SET built = ?, done_at = ?, say = 'it is here now. have a look.', changed = CASE state WHEN 'undone' THEN json_set(changed, '$.spent', json('true')) ELSE changed END, state = 'done' WHERE id = ?").run(now, now, row.id);
  return row;
}
