// "Erase for good" means everywhere. This takes erased things out of one daily copy of the room: `bun forget.ts <file> <id>...`
// It runs as a program of its own, after the erasing, because rewriting a year of days can take a second, and the room
// must not stand still for that.
import { Database } from "bun:sqlite";
import { scrub } from "../shared/doc";
import { forgetInAsks } from "./asks-table";

export function forgetIn(file: string, ids: string[]): boolean {
  const db = new Database(file, { readwrite: true, create: false });
  try {
    db.exec("PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON;");
    const without = (text: string): string | null => {
      if (!ids.some((id) => text.includes(JSON.stringify(id)))) return null;
      let doc = JSON.parse(text);
      let changed = false;
      for (const id of ids) {
        const res = scrub(doc, id);
        doc = res.doc;
        changed ||= res.changed;
      }
      return changed ? JSON.stringify(doc) : null;
    };
    let changed = false;
    db.transaction(() => {
      const now = db.query<{ value: string }, []>("SELECT value FROM kv WHERE key = 'doc'").get();
      const clean = now && without(now.value);
      if (clean) {
        db.query("UPDATE kv SET value = ? WHERE key = 'doc'").run(clean);
        changed = true;
      }
      for (const { id } of db.query<{ id: number }, []>("SELECT id FROM snapshots").all()) {
        const day = db.query<{ doc: string }, [number]>("SELECT doc FROM snapshots WHERE id = ?").get(id);
        const rest = day && without(day.doc);
        if (!rest) continue;
        db.query("UPDATE snapshots SET doc = ? WHERE id = ?").run(rest, id);
        changed = true;
      }
      if (forgetInAsks(db, ids)) changed = true;
    })();
    if (changed) db.exec("VACUUM"); // what was written over is still in the file until it is written afresh
    return changed;
  } finally {
    db.close();
  }
}

if (import.meta.main) {
  const [file, ...ids] = process.argv.slice(2);
  if (file && ids.length) forgetIn(file, ids);
}
