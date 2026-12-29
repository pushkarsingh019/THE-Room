// This code is read by everybody, and written by people at home: nothing of whoever wrote it may come along with it.
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

const root = join(import.meta.dir, "../..");
// what git keeps, or is about to. (Whoever has this as a download, without git, has nothing that could be passed on.)
const kept = Bun.which("git") ? Bun.spawnSync(["git", "ls-files", "-z"], { cwd: root }).stdout.toString() : "";
const files = kept.split("\0").filter((f) => f && existsSync(join(root, f)));
const read = (f: string) => readFileSync(join(root, f)).toString("latin1");

const PRIVATE: Record<string, RegExp> = {
  // /Users/<name>, /home/<name>, C:\Users\<name>, and such a path written as one word, as some tools do: -Users-<name>-…
  // ("you" is anybody; "room", "bun" and "node" are who runs inside a container)
  "a home folder": /(?:\/(?:Users|home)\/|\b[A-Z]:\\{1,2}Users\\{1,2}|-Users-)(?!(?:you|room|bun|node)\b)[a-z0-9_][\w.-]*/i,
  // (example.ts.net is nobody's; where Tailscale's addresses begin and end, and its own server of names, are the same for everybody)
  "an address on Tailscale": /\b(?!example\.)[a-z0-9-]+\.ts\.net\b|\b100\.(?!64\.0\.0\b|127\.255\.255\b|100\.100\.100\b)(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}\b|\bfd7a:115c:a1e0:(?!:)[\da-f:]+/i,
  // the link that lets somebody into their room, the one it is set up with, and what the relay, the helper and Tailscale open for
  "a key": /\b(?:enter|setup)\?k=[\w-]{16,}|(?:TURN_SECRET|static-auth-secret)(?:<\/key>\s*<string>|\s*[=:]\s*["']?)(?=[\w+\/-]*\d)[\w+\/-]{16,}|\bsk-ant-[\w-]{16,}|\btskey-[\w-]{16,}/i,
  // (what ends in example, example.com, .net or .org is nobody's, a noreply address is there to be seen, and icon@2x.png is a picture)
  "an e-mail address": /\b(?!git@github\.com\b|noreply@)[\w.%+-]+@(?!\d+x\.|(?:[\w-]+\.)*example(?:\.(?:com|net|org))?(?![\w-]|\.\w)|users\.noreply\.github\.com\b)(?:[a-z0-9-]+\.)+[a-z]{2,}\b/i,
};
/** The licences of others have addresses in them, and are passed on as they are. */
const NOTICE = /(?:^|[-_.])(?:licen[cs]es?|notices?|copying)(?:[-_.]|$)/i;
/** What there is of it in a file. (In what is not text, a few letters round an @ come about by chance.) */
const found = (text: string, name = "a.ts") =>
  Object.keys(PRIVATE).filter((what) => !(what === "an e-mail address" && (NOTICE.test(basename(name)) || text.slice(0, 8000).includes("\0"))) && PRIVATE[what]!.test(text));

/** A picture that says where, when, by whom or with what it was made: EXIF as each kind of file keeps it, XMP, and Photoshop's own. */
const SAYS = /Exif\0\0|eXIf|EXIF.{4}(?:II\*\0|MM\0\*)|infe.{8}Exif\0|ns\.adobe\.com\/xap\/|<x:xmpmeta|Photoshop 3\.0\0/s;

describe("what everybody can read has nothing private in it", () => {
  test.if(files.length > 0)("no home folder, no address on Tailscale, no key and no e-mail address in any file", () => {
    expect(files.length).toBeGreaterThan(400);
    // (only the beginning of it is said: this may be running where others can read along)
    expect(files.flatMap((f) => found(read(f), f).map((what) => `${f}: ${what}, ${read(f).match(PRIVATE[what]!)![0].slice(0, 12)}…`))).toEqual([]);
  });

  test.if(files.length > 0)("no picture says where or with what it was taken", () => {
    const pictures = files.filter((f) => /\.(webp|png|jpe?g|heic|avif|gif|tiff?|room|piece)$/i.test(f));
    expect(pictures.length).toBeGreaterThan(150);
    // (that one is for a test, and only says that it was taken at the Eiffel Tower)
    expect(pictures.filter((f) => SAYS.test(read(f)))).toEqual(["tests/pictures/where.heic"]);
  });

  test("and each of these would be noticed", () => {
    // (written in two parts, or this file would be the first in which something is found)
    const is = (what: string, ...of: [string, string][]) => { for (const [a, b] of of) expect([b, ...found(a + b)]).toEqual([b, what]); };
    is("a home folder", ["/Us", "ers/somebody/room"], ["/ho", "me/pi/room"], ["C:\\Us", "ers\\Somebody"], ["/tmp/x/-Us", "ers-somebody-Documents"]);
    is("an address on Tailscale", ["https://mini.tail1a2b3c", ".ts.net:8445"], ["mac.cat-dog", ".ts.net"], ["http://100", ".101.102.103:4477"], ["fd7a:115c", ":a1e0:ab12::5"]);
    is("a key", ["/enter", "?k=AbCdEfGhIjKlMnOpQrStUvWxYz012345"], ["/setup", "?k=0123456789abcdefghijABCD"], ["ROOM_TURN_SECRET", "=0123456789abcdef0123"], ["static-auth", "-secret=Zm9vYmFyYmF6cXV4+/0123"], ["<key>ROOM_TURN_SECRET</key>\n<str", "ing>0123456789abcdef0123</string>"], ["sk-", "ant-api03-abcdefghijklmnop"]);
    is("an e-mail address", ["some.one", "@university.edu"], ["mailto:a_b+c", "@mail.example.co"], ["Somebody <s", "@example.community>"]);
    for (const p of ["\xff\xe1\0\x08Exif\0\0II*\0", "\0\0\0\x08eXIfMM\0*", "EXIF\x08\0\0\0II*\0", "<x:xmpmeta"]) expect(SAYS.test(p)).toBe(true);
    // and what is nobody's may stay
    for (const p of ["/Users/you/room", "/home/bun/app", "~/.local/share/room", "https://my-mac.example.ts.net:8445", "https://$TS_NAME:8445", "100.64.0.0-100.127.255.255", "/enter?k=${key}", "/setup?k=nope", "ROOM_TURN_SECRET=${TURN_SECRET:?say one in .env}", "TURN_SECRET=$(openssl rand -hex 24)", "ana@example.org", "a@b.example", "1+you@users.noreply.github.com", "git@github.com:you/room.git", "react@19.3.1", "icon@2x.png", "@types/node"])
      expect([p, ...found(p)]).toEqual([p]);
  });
});
