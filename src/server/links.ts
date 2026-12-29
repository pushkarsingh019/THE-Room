// The two private links, as `main.ts links` prints them, and `links new <name>`: a new one for somebody whose link got into
// the wrong hands or whose phone was lost. A room that is running notices by itself (see `newLinks` in room.ts).
import { Database } from "bun:sqlite";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { readKVReadOnly } from "./store";

type Kept = Record<"a" | "b", { id: "a" | "b"; name: string; key: string }>;

const linkOf = (base: string, m: { key: string }) => `${base}/enter?k=${m.key}`;

/** Printing them changes nothing: no folder, table or file is made. Only `new` writes, and only the keys. */
export function printLinks(dir: string, base: string, args: string[], print: (s: string) => void = console.log): number {
  const kv = readKVReadOnly(dir, ["members", "setupToken"]);
  const members: Kept | null = kv.members ? JSON.parse(kv.members) : null;
  if (!members) {
    print(`Not set up yet. Open: ${base}/setup?k=${kv.setupToken ?? "(start the room once first)"}`);
    return args.length ? 1 : 0;
  }
  if (!args.length) {
    for (const id of ["a", "b"] as const) print(`${members[id].name}: ${linkOf(base, members[id])}`);
    return 0;
  }
  const whose = args[0] === "new" ? args.slice(1).join(" ").trim().toLowerCase() : "";
  const is = (m: Kept["a"]) => whose === "both" || whose === m.name.toLowerCase();
  // (two of the same name: then "a" and "b" say which)
  const who = (["a", "b"] as const).filter((id) => is(members[id]) || whose === id);
  if (!who.length || (who.length > 1 && whose !== "both")) {
    print(`Whose link is to be a new one?  links new ${members.a.name}  ·  links new ${members.b.name}  ·  links new both`);
    if (who.length) print(`Both are called that: say "a" for the first of the two names, or "b" for the second.`);
    return 1;
  }
  const db = new Database(join(dir, "room.db"), { readwrite: true, create: false });
  try {
    db.exec("PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON;"); // (the room itself is probably running)
    const now = db
      .transaction(() => {
        const kept: Kept = JSON.parse(db.query<{ value: string }, []>("SELECT value FROM kv WHERE key = 'members'").get()!.value);
        for (const id of who) kept[id].key = randomBytes(24).toString("base64url");
        db.query("UPDATE kv SET value = ? WHERE key = 'members'").run(JSON.stringify(kept));
        return kept;
      })
      .immediate();
    for (const id of who) print(`${now[id].name}: ${linkOf(base, now[id])}`);
    print("The link before it opens nothing any more. Within ten seconds everybody who is in the room by it is out,");
    print("their own devices too: open the new link once on each, and add the app to the home screen again.");
    return 0;
  } finally {
    db.close();
  }
}
