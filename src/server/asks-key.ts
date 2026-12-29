// The key that the helper goes by. One of the two puts it in, in the room itself, and either of them can take it out again.
// It lies in a file of its own that only this computer's user can read, and not in the database: that is copied every day,
// and a key that was taken out would live on in the copies.
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { USER_IDS, type UserId } from "../shared/doc";

export interface Key {
  key: string;
  /** who put it in: it is theirs, and they pay for what it is used for */
  by: UserId;
}

const fileOf = (data: string) => join(data, "helper-key.json");

/** Something that can be sent along as a key at all. (Whether it is one, only Claude can say.) */
export const couldBeKey = (v: unknown): v is string => typeof v === "string" && /^[\x21-\x7e]{8,400}$/.test(v);

export function readKey(data: string): Key | null {
  try {
    const { key, by } = JSON.parse(readFileSync(fileOf(data), "utf8"));
    return couldBeKey(key) && USER_IDS.includes(by) ? { key, by } : null;
  } catch {
    return null; // (there is none, which is how every room begins)
  }
}

/** Keep this one instead of the one before, or none any more. */
export function keepKey(data: string, k: Key | null) {
  const file = fileOf(data);
  if (!k) return rmSync(file, { force: true });
  writeFileSync(`${file}.new`, JSON.stringify(k), { mode: 0o600 });
  renameSync(`${file}.new`, file);
}
