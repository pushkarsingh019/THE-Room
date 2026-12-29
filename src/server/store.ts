// Where the room is kept on disk: one SQLite file plus a folder of pictures.
import { Database } from "bun:sqlite";
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { ASKS_TABLE, forgetInAsks } from "./asks-table";
import { assetsIn, docBytes, docText, migrate, SCHEMA, scrub, type Doc, type UserId } from "../shared/doc";

export function dayOf(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const STEP = 16 * 1024;
/**
 * The room as it goes into the database, with blank space at the end to round its size up. SQLite writes only the pages
 * that differ when a value keeps its size, and all of it when the size changes: without this, every bit of a pen stroke
 * on a full drawing board would write the whole room to the disk twice.
 */
function toKeep(doc: Doc): string {
  return docText(doc) + " ".repeat((STEP - (docBytes(doc) % STEP)) % STEP);
}

export interface SnapshotInfo {
  day: string;
  kind: string; // "day" for the automatic one, "kept" for a moment someone kept by hand
  at: number;
}

export interface CommitOpts {
  erasedIds?: string[];
  /** when the oldest of the erased things was made: no earlier copy of the room can have it */
  erasedSince?: number;
  deletedAssets?: string[];
  claimedAssets?: string[];
  member?: UserId;
  dedupCid?: string;
  dedupHash?: string;
  writer?: string;
  seq?: number;
  remaps?: Record<string, string>;
}

export interface DedupResult {
  status: "new" | "duplicate" | "conflict";
  remaps?: Record<string, string>;
}

export const MAX_KEPT_SNAPSHOTS = 200;

/**
 * How long a picture is kept that nothing refers to. Long enough for a phone that was put away before it could hang the
 * picture it had sent, and longer than the oldest copy of the room, so that putting one back loses no pictures.
 * (What somebody erases goes at once.)
 */
const KEEP_UNUSED = 30 * 24 * 60 * 60 * 1000;

/** Read-only accessor for CLI inspection (e.g. `links`) without creating directories, tables, or WAL files. */
export function readKVReadOnly(dir: string, keys: string[]): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const k of keys) out[k] = null;
  const dbPath = join(dir, "room.db");
  if (!existsSync(dbPath)) return out;
  const db = new Database(dbPath, { readonly: true });
  try {
    const q = db.query<{ value: string }, [string]>("SELECT value FROM kv WHERE key = ?");
    for (const k of keys) out[k] = q.get(k)?.value ?? null;
  } finally {
    db.close();
  }
  return out;
}

export class Store {
  readonly db: Database;
  readonly assetsDir: string;
  readonly backupsDir: string;
  private qGet;
  private qSet;
  private qDel;
  private qFindDay;
  private qUpdateSnap;
  private qUpdateSnapDoc;
  private qInsertSnap;
  private qCountKept;
  private qPruneKept;
  private qListSnaps;
  private qGetSnap;
  private qMatchSnaps;
  private qAllSnapDocs;
  private qAllSnapIdDocs;
  private qGetCid;
  private qPutCid;
  private qPruneCids;
  private qGetWriterSeq;
  private qPutWriterSeq;
  private qAddPendingDel;
  private qListPendingDel;
  private qRemovePendingDel;
  private qStageAsset;
  private qGetStaged;
  private qAllStaged;
  private qClaimAsset;
  private qExpiredStaged;
  private lastSavedDoc: Doc | null = null;
  private cachedAssetsBytes: number | null = null;
  private seenCount = 0;

  constructor(readonly dir: string) {
    // (their letters, their photos and the two keys: nobody else who uses this computer is to look in)
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    this.assetsDir = join(dir, "assets");
    this.backupsDir = join(dir, "backups");
    mkdirSync(this.assetsDir, { recursive: true });
    mkdirSync(this.backupsDir, { recursive: true });
    mkdirSync(join(dir, "activities"), { recursive: true });
    this.cleanTempBackups();
    this.db = new Database(join(dir, "room.db"), { create: true });
    // FULL synchronous guarantees acknowledged WAL commits survive OS crashes and power loss.
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA busy_timeout = 5000;");
    // what is taken out of the file is blanked in it too, so that erased words are really gone
    this.db.exec("PRAGMA secure_delete = ON;");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        day TEXT NOT NULL,
        kind TEXT NOT NULL,
        at INTEGER NOT NULL,
        doc TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS snapshots_day ON snapshots (day, kind);
      CREATE TABLE IF NOT EXISTS seen_ops_v3 (
        member TEXT NOT NULL,
        cid TEXT NOT NULL,
        hash TEXT NOT NULL,
        remaps TEXT,
        at INTEGER NOT NULL,
        PRIMARY KEY (member, cid)
      );
      CREATE INDEX IF NOT EXISTS seen_ops_v3_at ON seen_ops_v3 (at);
      CREATE TABLE IF NOT EXISTS writer_seq_v2 (
        member TEXT NOT NULL,
        writer TEXT NOT NULL,
        last_seq INTEGER NOT NULL,
        last_hash TEXT NOT NULL,
        last_remaps TEXT,
        at INTEGER NOT NULL,
        PRIMARY KEY (member, writer)
      );
      CREATE TABLE IF NOT EXISTS pending_deletes (
        asset TEXT PRIMARY KEY,
        at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS to_forget (
        id TEXT PRIMARY KEY,
        since INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS staged_assets (
        asset TEXT PRIMARY KEY,
        by_user TEXT NOT NULL,
        at INTEGER NOT NULL
      );
      ${ASKS_TABLE}
    `);
    this.qGet = this.db.query<{ value: string }, [string]>("SELECT value FROM kv WHERE key = ?");
    this.qSet = this.db.query("INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value");
    this.qDel = this.db.query("DELETE FROM kv WHERE key = ?");
    this.qFindDay = this.db.query<{ id: number }, [string]>("SELECT id FROM snapshots WHERE day = ? AND kind = 'day'");
    this.qUpdateSnap = this.db.query("UPDATE snapshots SET at = ?, doc = ? WHERE id = ?");
    this.qUpdateSnapDoc = this.db.query("UPDATE snapshots SET doc = ? WHERE id = ?");
    this.qInsertSnap = this.db.query("INSERT INTO snapshots (day, kind, at, doc) VALUES (?, ?, ?, ?)");
    this.qCountKept = this.db.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM snapshots WHERE kind = 'kept'");
    this.qPruneKept = this.db.query("DELETE FROM snapshots WHERE id IN (SELECT id FROM snapshots WHERE kind = 'kept' ORDER BY at DESC LIMIT -1 OFFSET ?)");
    this.qListSnaps = this.db.query<SnapshotInfo & { id: number }, []>("SELECT id, day, kind, at FROM snapshots ORDER BY at ASC");
    this.qGetSnap = this.db.query<{ doc: string }, [number]>("SELECT doc FROM snapshots WHERE id = ?");
    this.qMatchSnaps = this.db.query<{ id: number; doc: string }, [string]>("SELECT id, doc FROM snapshots WHERE instr(doc, ?) > 0");
    this.qAllSnapDocs = this.db.query<{ doc: string }, []>("SELECT doc FROM snapshots");
    this.qAllSnapIdDocs = this.db.query<{ id: number; doc: string }, []>("SELECT id, doc FROM snapshots");
    this.qGetCid = this.db.query<{ hash: string; remaps: string | null }, [string, string]>("SELECT hash, remaps FROM seen_ops_v3 WHERE member = ? AND cid = ?");
    this.qPutCid = this.db.query("INSERT OR IGNORE INTO seen_ops_v3 (member, cid, hash, remaps, at) VALUES (?, ?, ?, ?, ?)");
    this.qPruneCids = this.db.query("DELETE FROM seen_ops_v3 WHERE rowid IN (SELECT rowid FROM seen_ops_v3 ORDER BY at DESC LIMIT -1 OFFSET 2000)");
    this.qGetWriterSeq = this.db.query<{ last_seq: number; last_hash: string; last_remaps: string | null }, [string, string]>(
      "SELECT last_seq, last_hash, last_remaps FROM writer_seq_v2 WHERE member = ? AND writer = ?",
    );
    this.qPutWriterSeq = this.db.query(
      "INSERT INTO writer_seq_v2 (member, writer, last_seq, last_hash, last_remaps, at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(member, writer) DO UPDATE SET last_seq = excluded.last_seq, last_hash = excluded.last_hash, last_remaps = excluded.last_remaps, at = excluded.at",
    );
    this.qAddPendingDel = this.db.query("INSERT OR IGNORE INTO pending_deletes (asset, at) VALUES (?, ?)");
    this.qListPendingDel = this.db.query<{ asset: string }, []>("SELECT asset FROM pending_deletes");
    this.qRemovePendingDel = this.db.query("DELETE FROM pending_deletes WHERE asset = ?");
    this.qStageAsset = this.db.query("INSERT OR REPLACE INTO staged_assets (asset, by_user, at) VALUES (?, ?, ?)");
    this.qGetStaged = this.db.query<{ by_user: string }, [string]>("SELECT by_user FROM staged_assets WHERE asset = ?");
    this.qAllStaged = this.db.query<{ asset: string }, []>("SELECT asset FROM staged_assets");
    this.qClaimAsset = this.db.query("DELETE FROM staged_assets WHERE asset = ?");
    this.qExpiredStaged = this.db.query<{ asset: string }, [number]>("SELECT asset FROM staged_assets WHERE at < ?");
  }

  private cleanTempBackups() {
    try {
      for (const f of readdirSync(this.backupsDir)) {
        if (f.includes(".db.tmp.")) rmSync(join(this.backupsDir, f), { force: true });
      }
    } catch {}
  }

  get(key: string): string | null {
    const row = this.qGet.get(key);
    return row?.value ?? null;
  }

  set(key: string, value: string) {
    this.qSet.run(key, value);
  }

  del(key: string) {
    this.qDel.run(key);
  }

  getJSON<T>(key: string): T | null {
    const v = this.get(key);
    return v ? (JSON.parse(v) as T) : null;
  }

  /**
   * About to bring the room up to a newer shape: keep a copy of it as it was. An older release cannot read the new shape,
   * so if this one turns out not to work, that copy is the way back (see rollback in scripts/deploy.sh). It is not one
   * of the daily copies and is not cleaned up with them.
   */
  keepOldShape() {
    const old = this.getJSON<any>("doc");
    if (old && typeof old.schema === "number" && old.schema < SCHEMA) this.copyTo(join(this.backupsDir, `before-schema-${SCHEMA}.db`));
  }

  /**
   * About to put furniture into a room from before there was any. An older release opens such a room all the same, but shows
   * each piece as a white card, so going back to one means putting this copy back too.
   */
  keepUnfurnished() {
    this.copyTo(join(this.backupsDir, "before-furniture.db"));
  }

  loadDoc(): Doc | null {
    const raw = this.getJSON<any>("doc");
    return raw ? migrate(raw) : null;
  }

  /**
   * Check whether a batch was already committed:
   * 1. Check retained exact CID+hash table FIRST so older-sequence CID conflicts are never masked by watermark fallback.
   * 2. Check durable per-writer monotonic sequence watermark (survives arbitrary offline durations beyond CID pruning).
   * Returns persisted `remaps` on duplicates so lost singleton-merge acknowledgments still heal dependent ops.
   */
  checkDedup(member: UserId, opts: { cid?: string; writer?: string; seq?: number; hash: string }): DedupResult {
    const parseRemaps = (raw: string | null): Record<string, string> | undefined => {
      if (!raw) return undefined;
      try {
        return JSON.parse(raw) as Record<string, string>;
      } catch {
        return undefined;
      }
    };
    if (opts.cid) {
      const row = this.qGetCid.get(member, opts.cid);
      if (row) {
        return row.hash === opts.hash ? { status: "duplicate", remaps: parseRemaps(row.remaps) } : { status: "conflict" };
      }
    }
    if (opts.writer && typeof opts.seq === "number" && Number.isInteger(opts.seq) && opts.seq > 0) {
      const row = this.qGetWriterSeq.get(member, opts.writer);
      if (row) {
        if (opts.seq < row.last_seq) return { status: "duplicate" };
        if (opts.seq === row.last_seq) {
          return row.last_hash === opts.hash ? { status: "duplicate", remaps: parseRemaps(row.last_remaps) } : { status: "conflict" };
        }
      }
    }
    return { status: "new" };
  }

  /** How far one page's changes have got (0: none yet). */
  lastSeq(member: UserId, writer: string): number {
    return this.qGetWriterSeq.get(member, writer)?.last_seq ?? 0;
  }

  stageAsset(asset: string, user: UserId, now: number) {
    this.qStageAsset.run(asset, user, now);
  }

  /** Verify an asset exists on disk and, if staged, belongs to `user`. */
  canUseAsset(asset: string, user: UserId): boolean {
    if (!existsSync(join(this.assetsDir, asset))) return false;
    const staged = this.qGetStaged.get(asset);
    return !staged || staged.by_user === user;
  }

  assetsTotalBytes(forceScan = false): number {
    if (!forceScan && this.cachedAssetsBytes !== null) return this.cachedAssetsBytes;
    let total = 0;
    try {
      for (const f of readdirSync(this.assetsDir)) {
        if (f.includes(".tmp.")) continue;
        try {
          total += statSync(join(this.assetsDir, f)).size;
        } catch {}
      }
    } catch {}
    this.cachedAssetsBytes = total;
    return total;
  }

  noteAssetBytesDelta(delta: number) {
    if (this.cachedAssetsBytes !== null) this.cachedAssetsBytes = Math.max(0, this.cachedAssetsBytes + delta);
  }

  /**
   * Reconcile the assets directory against live DB state:
   * - removes orphaned `.tmp.*` upload fragments older than 5 minutes
   * - removes untracked unreferenced asset files (e.g. crash between renameSync and stageAsset) after KEEP_UNUSED
   * - recomputes the cached total asset size
   */
  reconcileAssetsOnDisk(doc: Doc | null, now = Date.now()): number {
    let removed = 0;
    try {
      const used = this.assetsInUse(doc);
      const staged = new Set<string>();
      for (const row of this.qAllStaged.iterate()) staged.add(row.asset);
      let total = 0;
      for (const f of readdirSync(this.assetsDir)) {
        const p = join(this.assetsDir, f);
        let st;
        try {
          st = statSync(p);
        } catch {
          continue;
        }
        const ageMs = now - st.mtimeMs;
        if (f.includes(".tmp.")) {
          if (ageMs > 5 * 60 * 1000) {
            try {
              unlinkSync(p);
              removed += 1;
            } catch {}
          }
          continue;
        }
        if (!used.has(f) && !staged.has(f) && ageMs > KEEP_UNUSED) {
          try {
            unlinkSync(p);
            removed += 1;
            continue;
          } catch {}
        }
        total += st.size;
      }
      this.cachedAssetsBytes = total;
    } catch {}
    return removed;
  }

  /** Atomically commit initial setup: members, room document, first day snapshot, and setup token removal. */
  commitSetup(members: unknown, doc: Doc, now: number) {
    const docJson = toKeep(doc);
    const membersJson = JSON.stringify(members);
    const day = dayOf(now);
    this.db.transaction(() => {
      this.qSet.run("members", membersJson);
      this.qSet.run("doc", docJson);
      const row = this.qFindDay.get(day);
      if (row) this.qUpdateSnap.run(now, docJson, row.id);
      else this.qInsertSnap.run(day, "day", now, docJson);
      this.qDel.run("setupToken");
    })();
    this.lastSavedDoc = doc;
  }

  /** Save the room, and keep today's snapshot up to date with it. */
  saveDoc(doc: Doc, now: number) {
    if (this.lastSavedDoc === doc) return;
    const json = toKeep(doc);
    const day = dayOf(now);
    this.db.transaction(() => {
      this.qSet.run("doc", json);
      const row = this.qFindDay.get(day);
      if (row) this.qUpdateSnap.run(now, json, row.id);
      else this.qInsertSnap.run(day, "day", now, json);
    })();
    this.lastSavedDoc = doc;
  }

  /**
   * Atomically persist a document mutation, snapshot scrubbing for erased objects, staged-asset claims,
   * pending asset cleanup records, and per-writer / CID deduplication records in ONE SQLite transaction.
   * Does NOT perform filesystem cleanup inside this method (call drainPendingDeletes after publishing).
   */
  commitMutation(doc: Doc, now: number, opts: CommitOpts = {}) {
    const docChanged = doc !== this.lastSavedDoc;
    const erasedIds = opts.erasedIds ?? [];
    const deletedAssets = opts.deletedAssets ?? [];
    const claimedAssets = opts.claimedAssets ?? [];
    const remapsJson = opts.remaps && Object.keys(opts.remaps).length ? JSON.stringify(opts.remaps) : null;
    this.db.transaction(() => {
      if (docChanged) {
        const json = toKeep(doc);
        const day = dayOf(now);
        this.qSet.run("doc", json);
        const row = this.qFindDay.get(day);
        if (row) this.qUpdateSnap.run(now, json, row.id);
        else this.qInsertSnap.run(day, "day", now, json);
      }
      if (erasedIds.length) {
        // Stream snapshots once and scrub every erased ID in a single traversal without accumulating snapshot docs in memory.
        const needles = erasedIds.map((id) => JSON.stringify(id));
        const updates: { id: number; doc: string }[] = [];
        for (const snap of this.qAllSnapIdDocs.iterate()) {
          if (!needles.some((n) => snap.doc.includes(n))) continue;
          let cur = JSON.parse(snap.doc);
          let changed = false;
          for (const id of erasedIds) {
            const res = scrub(cur, id);
            if (res.changed) {
              cur = res.doc;
              changed = true;
            }
          }
          if (changed) updates.push({ id: snap.id, doc: JSON.stringify(cur) });
        }
        for (const u of updates) this.qUpdateSnapDoc.run(u.doc, u.id);
        forgetInAsks(this.db, erasedIds);
        // the daily copies are files of their own: that is done afterwards (see forgetErased)
        for (const id of erasedIds) this.db.query("INSERT OR REPLACE INTO to_forget (id, since) VALUES (?, ?)").run(id, opts.erasedSince ?? 0);
      }
      for (const asset of claimedAssets) this.qClaimAsset.run(asset);
      for (const asset of deletedAssets) this.qAddPendingDel.run(asset, now);
      if (opts.member && opts.writer && typeof opts.seq === "number" && opts.dedupHash) {
        this.qPutWriterSeq.run(opts.member, opts.writer, opts.seq, opts.dedupHash, remapsJson, now);
      }
      if (opts.member && opts.dedupCid && opts.dedupHash) {
        this.qPutCid.run(opts.member, opts.dedupCid, opts.dedupHash, remapsJson, now);
        this.seenCount += 1;
        if (this.seenCount >= 200) {
          this.seenCount = 0;
          this.qPruneCids.run();
        }
      }
    })();
    if (docChanged) this.lastSavedDoc = doc;
  }

  /** Best-effort, fully guarded post-commit removal of erased and expired-unclaimed staged assets. */
  drainPendingDeletes(doc: Doc | null, now = Date.now()) {
    try {
      const expired = this.qExpiredStaged.all(now - KEEP_UNUSED);
      if (expired.length) {
        this.db.transaction(() => {
          for (const { asset } of expired) {
            this.qClaimAsset.run(asset);
            this.qAddPendingDel.run(asset, now);
          }
        })();
      }
      const pending = this.qListPendingDel.all();
      if (!pending.length) return;
      const used = this.assetsInUse(doc);
      for (const { asset } of pending) {
        if (used.has(asset)) {
          this.qRemovePendingDel.run(asset);
          continue;
        }
        const path = join(this.assetsDir, asset);
        try {
          if (existsSync(path)) {
            const sz = statSync(path).size;
            unlinkSync(path);
            this.noteAssetBytesDelta(-sz);
          }
          this.qRemovePendingDel.run(asset);
        } catch {
          // leave in pending_deletes so a future pass retries cleanly
        }
      }
    } catch {
      // Never propagate post-commit cleanup failures into live mutation handling
    }
  }

  /** Keep this exact moment, by hand (bounded to MAX_KEPT_SNAPSHOTS). */
  keep(doc: Doc, now: number) {
    this.db.transaction(() => {
      this.qInsertSnap.run(dayOf(now), "kept", now, JSON.stringify(doc));
      const { n } = this.qCountKept.get() ?? { n: 0 };
      if (n > MAX_KEPT_SNAPSHOTS) this.qPruneKept.run(MAX_KEPT_SNAPSHOTS);
    })();
  }

  snapshots(): (SnapshotInfo & { id: number })[] {
    return this.qListSnaps.all();
  }

  /** An old room, brought up to today's shapes so it still loads. */
  snapshot(id: number): Doc | null {
    const row = this.qGetSnap.get(id);
    return row ? migrate(JSON.parse(row.doc)) : null;
  }

  /** Erasing reaches into the past: remove the object from every snapshot too. */
  scrubSnapshots(id: string): number {
    let changed = 0;
    const needle = JSON.stringify(id);
    const rows = this.qMatchSnaps.all(needle);
    if (!rows.length) return 0;
    this.db.transaction(() => {
      for (const row of rows) {
        const res = scrub(JSON.parse(row.doc), id);
        if (!res.changed) continue;
        this.qUpdateSnapDoc.run(JSON.stringify(res.doc), row.id);
        changed += 1;
      }
    })();
    return changed;
  }

  /** Pictures still referred to by the room or by any snapshot of it (streamed row by row). */
  assetsInUse(doc: Doc | null): Set<string> {
    const used = assetsIn(doc);
    for (const row of this.qAllSnapDocs.iterate()) {
      if (!row.doc.includes('"photo"')) continue;
      for (const a of assetsIn(JSON.parse(row.doc))) used.add(a);
    }
    return used;
  }

  removeAssetIfUnused(name: string, doc: Doc | null): boolean {
    if (this.assetsInUse(doc).has(name)) return false;
    const path = join(this.assetsDir, name);
    if (existsSync(path)) {
      let sz = 0;
      try {
        sz = statSync(path).size;
      } catch {}
      unlinkSync(path);
      if (sz > 0) this.noteAssetBytesDelta(-sz);
    }
    return true;
  }

  /**
   * A whole-file copy of the room, one per day, keeping the last `keep`. It is made in the first hour of the day, so it is
   * the room as the evening before left it, and it stays that: when the room is started again later that day (by an update,
   * for example), what is there by then goes into a file of its own.
   */
  backup(now: number, keep = 14): string {
    const today = join(this.backupsDir, `room-${dayOf(now)}.db`);
    const file = existsSync(today) ? join(this.backupsDir, "last-start.db") : today;
    this.copyTo(file);
    const all = readdirSync(this.backupsDir).filter((f) => /^room-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort();
    for (const old of all.slice(0, Math.max(0, all.length - keep))) rmSync(join(this.backupsDir, old), { force: true });
    return file;
  }

  private copyTo(file: string) {
    const tmp = `${file}.tmp.${process.pid}.${Date.now()}`;
    rmSync(tmp, { force: true });
    try {
      this.db.exec(`VACUUM INTO '${tmp.replaceAll("'", "''")}'`);
      renameSync(tmp, file);
    } catch (e) {
      rmSync(tmp, { force: true });
      throw e;
    }
  }

  private forgetting = false;
  private closed = false;

  /**
   * Take what was erased out of the daily copies too, one file at a time and by a program of its own, so nobody waits
   * for it. What is still to be done is written down, and picked up again if the room stops halfway.
   */
  async forgetErased(): Promise<void> {
    if (this.forgetting || this.closed) return;
    this.forgetting = true;
    try {
      for (;;) {
        const list = this.db.query<{ id: string; since: number }, []>("SELECT id, since FROM to_forget LIMIT 200").all();
        if (!list.length) return;
        // the last few changes are also in a file beside the room's own, which is otherwise only written over in time
        this.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
        const since = `room-${dayOf(Math.min(...list.map((x) => x.since)))}.db`;
        const copies = readdirSync(this.backupsDir).filter((f) => (/^room-\d{4}-\d{2}-\d{2}\.db$/.test(f) && f >= since) || /^(before-(schema-\d+|furniture)|last-start)\.db$/.test(f));
        for (const f of copies) {
          const p = Bun.spawn([process.execPath, join(import.meta.dir, "forget.ts"), join(this.backupsDir, f), ...list.map((x) => x.id)], { stdin: "ignore", stdout: "ignore", stderr: "ignore" });
          const code = await p.exited;
          if (this.closed) return;
          if (code !== 0 && existsSync(join(this.backupsDir, f))) return; // another time
        }
        this.db.transaction(() => {
          for (const { id } of list) this.db.query("DELETE FROM to_forget WHERE id = ?").run(id);
        })();
      }
    } catch {
      // another time: the list is still there
    } finally {
      this.forgetting = false;
    }
  }

  close() {
    this.closed = true;
    this.db.close();
  }
}
