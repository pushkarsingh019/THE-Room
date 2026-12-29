// What the two of them asked for that somebody has to build: the list, as `main.ts asks` prints it.
import { Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { partAt } from "../shared/asks";
import { listed, tickOff } from "./asks-table";
import { readKVReadOnly } from "./store";

const WHERE = { wall: "on the wall", sofa: "at the sofa", table: "at the table", outside: "by the window" };

/** Reading it changes nothing: no folder, table or file is made. Only `built <number>` writes, and only that one line. */
export function printAsks(dir: string, args: string[], print: (s: string) => void = console.log): number {
  const path = join(dir, "room.db");
  if (!existsSync(path)) {
    print("There is no room here yet.");
    return 1;
  }
  if (args[0] === "built") {
    const db = new Database(path, { readwrite: true, create: false });
    try {
      // (the room itself is probably running; and what is written over must not stay behind in the file, see forget.ts)
      db.exec("PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON;");
      const row = /^\d+$/.test(args[1] ?? "") ? tickOff(db, Number(args[1]), Date.now()) : null;
      print(row ? `Off the list: ${plain(row.later)}` : "Which one? Give its number in the list: asks built 2");
      return row ? 0 : 1;
    } finally {
      db.close();
    }
  }
  const members = JSON.parse(readKVReadOnly(dir, ["members"]).members ?? "null");
  const db = new Database(path, { readonly: true });
  try {
    const rows = listed(db);
    if (!rows.length) print("Nothing on the list: all they asked for could be done at once.");
    rows.forEach((r, i) => {
      const day = new Date(r.at).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
      print(`${String(i + 1).padStart(2)}. ${plain(r.later)}`);
      print(`    ${members?.[r.by_user]?.name ?? r.by_user}, ${day}, ${WHERE[partAt(r.x, r.y)]}: "${plain(r.words)}"${r.down ? " (the tag has been taken down since)" : ""}`);
    });
    return 0;
  } finally {
    db.close();
  }
}

/** Their words go to a terminal: on one line, and without anything a terminal would act on. */
const plain = (s: string) => s.replace(/\s+/g, " ").replace(/\p{C}/gu, "");
