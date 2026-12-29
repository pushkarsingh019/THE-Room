// Stands in for the Mac helper of music/ in the unit tests: it speaks the same over the line, plays a small made-up
// library, and does what a test tells it over a second line, as somebody sitting at that Mac would.
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { connect, createServer, type Socket } from "node:net";

const arg = (flag: string) => process.argv[process.argv.indexOf(flag) + 1]!;
const host = () => performance.now() + 5_000_000; // (another clock than the room's, as on a real Mac)

const songs: string[][] = [
  ["a1", "First", "Ana Band", "Album One"], ["a2", "Second", "Ana Band", "Album One"], ["a3", "Third", "Ana Band", "Album One"],
  ["b1", "Alone", "Ben Band", "Album Two"], ["c1", "Stray", "Nobody", ""],
];
let lists = [{ id: "L1", name: "both of them", songs: 2, ids: ["b1", "a1", "gone"] }];
const secs = Number(arg("--secs"));
const radio = process.argv.includes("--radio");
let state: "playing" | "paused" | "stopped" = "stopped";
let song = "";
let pos = 0;
let since = 0;
let listening = false;
let says: string | null = null;
let hangs = false;
let goesOn = false;
/** the playlist that Music says it is playing from: it calls the whole library one, too */
let from = "THE-LIBRARY";
/** what is on was picked by Music itself */
let picked = false;
/** what Autoplay has picked is to come next, one after the other: none of it is in the library, and it is on no playlist */
let picks: string[] = [];
const some = (n: string) => [n, `Picked ${n}`, "Some Band", "Elsewhere"];
/** what has been played, for "previous"; and does it say a new song's name with the old one's id at first? */
let past: string[] = [];
let halves = false;
let half: { id: string; until: number } | null = null;
/** how long it takes over something, in milliseconds, by what that is */
let slow: Record<string, number> = {};
let busy = false;
/** how long a song takes to begin, once it has been told to; the ones it will not play; and what it will not answer */
let comes = 60;
let refuses: string[] = [];
/** it begins every song at its beginning, whatever it is told */
let deaf = false;
/** it does not go on to the next song, whoever asks (a live station has none) */
let stays = false;
/** Autoplay is off: after the last song there is nothing */
let ends = false;
/** when it goes on by itself, it is first seen on the new song at the place of the old one (it was asked for one after the other) */
let mixes = false;
/** this many seconds before the end of a song it begins another one by itself, some way into it, as AutoMix does with what
 *  Autoplay has picked: that one is on no playlist */
let early = 0;
let into = 0.3;
/** and it begins that very song anew, because its owner has it repeat one */
let repeats = false;
let mute: string[] = [];
/** an album that is not in the library, as Music names its songs; and the last one that the room did not want any more */
const FAR = ["Far One", "Far Two (Remastered)", "Far Three"];
let dropped = -1;
let lost = false;
/** it is too busy to say what it is playing */
let nameless = false;
/** (radio does not say how long it is) */
const long = (id: string) => (radio && id !== "stray" ? 0 : secs);
const log: string[] = [];

const at = () => (state === "playing" ? pos + Math.max(0, host() - since) / 1000 : pos);
const seen = () => {
  const s = songs.find((x) => x[0] === song) ?? (/^p\d/.test(song) ? some(song) : undefined);
  const stray = { id: "0000000000000000", name: "Private Song", by: "Somebody", album: "Private", list: picked ? "" : from };
  const far = song.startsWith("far") && { id: "00000000D60B0001", name: FAR[Number(song.slice(3)) - 1]!, by: "Cem Band", album: "Far Away", list: "" };
  const about = far && state !== "stopped" && !nameless ? far : state === "stopped" || nameless ? { id: "", name: "", by: "", album: "", list: "" } : s ? { id: half && host() < half.until ? half.id : s[0], name: s[1], by: s[2], album: s[3], list: picked ? "" : from } : stray;
  return { state, ...about, secs: long(song), pos: at(), host: host() };
};

const [left, shut] = [arg("--ctl") + ".music", arg("--ctl") + ".shut"];
if (existsSync(shut)) process.exit(1); // (it cannot be started just now)
/** for how long Music has been heard on the Mac itself, in milliseconds: it played, and nobody listened to it */
let aloud = 0;
if (existsSync(left)) {
  const was = JSON.parse(readFileSync(left, "utf8"));
  const meanwhile = was.state === "playing" ? Date.now() - was.wall : 0;
  [state, song, picked, since] = [was.state, was.song, was.picked, host()];
  pos = was.pos + meanwhile / 1000;
  aloud = (was.aloud ?? 0) + meanwhile;
}
let last = host();
setInterval(() => {
  const t = host();
  if (state === "playing" && !listening) aloud += t - last;
  last = t;
}, 5);

let line: Socket;
function send(kind: number, body: Buffer) {
  const head = Buffer.alloc(5);
  head.writeUInt32LE(body.length, 0);
  head[4] = kind;
  line.write(Buffer.concat([head, body]));
}
const words = (o: any) => send(0, Buffer.from(JSON.stringify(o)));

function begin(id: string, from: number) {
  picked = false;
  [state, song, pos, since] = ["playing", id, from, host() + comes];
}
/** Autoplay goes on, that far into what it has picked */
function pick(from: number) {
  const was = song;
  begin(picks.shift()!, from);
  [picked, since] = [true, host()];
  past.push(was);
  if (halves) half = { id: was, until: host() + 70 };
}
const did: Record<string, (m: any) => any> = {
  hello: () => ({ v: 1, pid: process.pid }),
  count: () => ({ songs: songs.length, sum: songs.map((s) => s[0]).join(), lists }),
  library: () => ({
    sum: songs.map((s) => s[0]).join(),
    id: songs.map((s) => s[0]), name: songs.map((s) => s[1]), artist: songs.map((s) => s[2]), albumArtist: songs.map((s) => s[2]), album: songs.map((s) => s[3]),
    secs: songs.map((s) => long(s[0]!)), disc: songs.map(() => 1), no: songs.map((_, i) => i), added: songs.map((_, i) => 1000 + i), many: songs.map(() => false),
    lists,
  }),
  list: (m) => ({ ids: lists.find((l) => l.id === m.id)?.ids ?? [] }),
  seen: () => seen(),
  play: (m) => (songs.some((s) => s[0] === m.id) && !refuses.includes(m.id) ? (begin(m.id, deaf ? 0 : m.at), {}) : { err: "wont" }),
  store: () => ({ store: 143467 }),
  far: (m) => {
    if (lost || m.mark <= dropped || m.names.length !== FAR.length) return did.pause!({}), { err: "wont" };
    const there = song === `far${m.no}` && state === "playing" && at() < 2;
    if (!there) begin(`far${m.no}`, m.at);
    return { name: FAR[m.no - 1], by: "Cem Band", secs };
  },
  next: () => {
    if (picks.length) pick(0);
    else if (ends) [state, song, pos] = ["stopped", "", 0];
    else if (!stays) begin("stray", 0);
    return {};
  },
  previous: () => {
    const to = past.pop();
    if (!to) return { err: "wont" };
    begin(to, 0);
    picked = true;
    return {};
  },
  resume: (m) => {
    const s = seen();
    if (state === "stopped" || s.name !== m.name || (m.id && m.id !== s.id)) return { err: "wont" };
    if (state === "paused") [state, pos, since] = ["playing", m.at || pos, host() + comes];
    return {};
  },
  rewind: () => (([pos, since] = [0, host()]), {}),
  pause: () => (state === "playing" && ((pos = at()), (state = "paused")), {}),
  listen: (m) => ((listening = m.on), {}),
};

/** One thing after another, as the real one does it; only the time of day is told at once. */
let turn = Promise.resolve();
async function answer(m: any) {
  busy = true;
  if (slow[m.do]) await Bun.sleep(slow[m.do]!);
  busy = false;
  if (hangs) return;
  if (m.do === "cover") {
    const re = Buffer.alloc(4);
    re.writeUInt32LE(m.re, 0);
    send(2, Buffer.concat([re, m.song === "b1" ? Buffer.alloc(0) : Buffer.from(`jpeg of ${m.song ?? m.list ?? "now " + song} at ${m.size}`)]));
  } else if (mute.includes(m.do)) words({ re: m.re, err: "away" });
  else if (says && !["hello", "clock"].includes(m.do)) words({ re: m.re, err: says });
  else words({ re: m.re, ...did[m.do]!(m) });
}

let have = "";
line = connect(arg("--line"), () => {
  line.on("data", (d) => {
    have += d;
    for (let i; (i = have.indexOf("\n")) >= 0; have = have.slice(i + 1)) {
      const m = JSON.parse(have.slice(0, i));
      if (!["hello", "clock", "seen"].includes(m.do)) log.push([m.do, m.id ?? m.on ?? (m.do === "far" ? `${m.album}/${m.no}` : ""), m.at ? Math.round(m.at * 10) / 10 : ""].filter((x) => x !== "").join(" "));
      if (m.do === "clock") words({ re: m.re, host: host() });
      else if (m.do === "drop") words({ re: m.re, ok: (dropped = m.mark) });
      else turn = turn.then(() => answer(m));
    }
  });
  line.on("close", () => process.exit(0));
});
line.on("error", () => process.exit(1));
setTimeout(() => process.exit(0), 180_000); // (whatever became of the test, it is over by now)

// Music goes on by itself, says what it does, and is heard
let seq = 0;
const start = host();
setInterval(() => {
  if (picks.length && state === "playing" && at() >= secs - early) pick(early ? into : 0);
  else if (early && !picks.length && state === "playing" && song !== "stray" && at() >= secs - early) {
    begin(repeats ? song : "stray", into);
    [picked, since] = [!repeats, host()];
  }
  if (state === "playing" && long(song) && at() >= secs && song !== "stray") {
    const next = song.startsWith("far") && Number(song.slice(3)) + 1;
    if (next && next <= FAR.length) return begin(`far${next}`, 0); // (Music goes on along the album)
    if (goesOn) {
      begin("stray", 0);
      picked = true;
      if (mixes) return void words({ ev: "seen", ...seen(), pos: secs });
    } else [state, song, pos] = ["stopped", "", 0];
    if (listening && !busy) words({ ev: "seen", ...seen() });
  }
}, 10);
setInterval(() => listening && !hangs && !busy && words({ ev: "seen", ...seen() }), 50);
setInterval(() => {
  while (start + (seq + 5) * 20 < host()) {
    if (listening && !hangs) {
      const n = 5;
      const body = Buffer.alloc(17 + n * (4 + 60 + 20));
      body.writeUInt32LE(1, 0);
      body.writeUInt32LE(seq, 4);
      body.writeDoubleLE(start + seq * 20, 8);
      body[16] = n;
      for (let i = 0, o = 17; i < n; i++, o += 84) {
        body.writeUInt16LE(60, o);
        body.writeUInt16LE(20, o + 2);
        body.fill(1, o + 4, o + 84);
      }
      send(1, body);
    }
    seq += 5;
  }
}, 20);

// what the test says: somebody at the Mac pauses, chooses something else, and so on
rmSync(arg("--ctl"), { force: true }); // (one that has died leaves its door behind)
createServer((s) => {
  s.on("data", (d) => {
    const m = JSON.parse(String(d));
    if (m.says !== undefined) says = m.says;
    if (m.goesOn !== undefined) goesOn = m.goesOn;
    if (m.hangs) hangs = true;
    if (m.play) begin(m.play, m.at ?? 0);
    if (m.picked) picked = true; // (or found by somebody in Apple Music: that is on no playlist either)
    if (m.pause) did.pause!({});
    if (m.stop) [state, song, pos] = ["stopped", "", 0];
    if (m.blip) words({ ev: "seen", ...seen(), ...(m.blip === "stopped" ? { id: "", name: "", pos: 0 } : {}), state: m.blip });
    if (m.nameless !== undefined) nameless = m.nameless;
    if (m.aloud !== undefined) aloud = m.aloud;
    if (m.silence !== undefined) words({ ev: m.silence ? "silence" : "sound" });
    if (m.slow) slow = m.slow;
    if (m.from) from = m.from;
    if (m.lists) lists = m.lists;
    if (m.add) songs.push(m.add);
    if (m.comes) comes = m.comes;
    if (m.mute) mute = m.mute;
    if (m.refuses) refuses = m.refuses;
    if (m.deaf) deaf = true;
    if (m.mixes) mixes = true;
    if (m.early !== undefined) early = m.early;
    if (m.into !== undefined) into = m.into;
    if (m.repeats) repeats = true;
    if (m.stays) stays = true;
    if (m.ends) ends = true;
    if (m.picks) picks = m.picks;
    if (m.halves) halves = true;
    if (m.lost !== undefined) lost = m.lost;
    if (m.die) {
      // Music itself goes on, whatever becomes of its helper
      writeFileSync(left, JSON.stringify({ state, song, picked, pos: at(), wall: Date.now(), aloud }));
      if (m.die === "for a while") writeFileSync(shut, "");
      process.exit(1);
    }
    s.write(JSON.stringify({ pid: process.pid, log, state, song, listening, pos: at(), aloud: Math.round(aloud) }) + "\n");
  });
}).listen(arg("--ctl"));
