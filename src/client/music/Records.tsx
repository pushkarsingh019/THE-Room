// The crate of records: what is in Apple Music on the Mac this room runs on. Pull one out, look at it, put it on.
import { memo, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { PLAYING_NOW, SHARED, SHELVES, type Crate, type OnPlayer, type PulledOut, type Shelf, type Sleeve, type Trouble } from "../../shared/music";
import { Icon } from "../icons";
import { other, set, useStore } from "../store";
import { putPlayer, whereIsIt } from "./away";
import { AtApple, FromApple, useFar } from "./Far";
import { ask, coverUrl, howLoud, into, useMusic } from "./music";
import { canPlay } from "./player";

// ---------------------------------------------------------------- in words

function troubleIn(t: Trouble, owner: string): string {
  switch (t) {
    case "nowhere":
      return "There are no records in this room. They come out of the Music app of a Mac, when the room runs on one.";
    case "none":
      return `There are no records here yet. On the Mac this room runs on, ${owner} has to run “bash scripts/records.sh” once.`;
    case "ask":
      return `The Mac this room runs on has not been asked yet whether the room may use Music. There, ${owner} has to run “bash scripts/records.sh” once.`;
    case "refused":
      return "The Mac does not let the room use Music. That can be changed there: System Settings, Privacy & Security, Automation, Room Records.";
    case "silent":
      return "Music plays, but no sound comes from it. It may be turned down in Music itself, or the Mac does not let the room hear it: System Settings, Privacy & Security, Screen & System Audio Recording.";
    case "away":
      return "Music does not answer just now. Try it again in a moment.";
    case "busy":
      return `${owner} is listening to something in Music, so it is left alone.`;
    case "wont":
      return "That one would not play.";
    case "far":
      return "That one could not be put on from Apple Music just now.";
    case "past":
      return "Music is not playing that any more.";
    case "film":
      return "A film is on. The records wait until it is over.";
  }
}
const SHELF_NAMES: Record<Shelf, string> = { lately: "lately", albums: "albums", playlists: "playlists" };
const minutes = (secs: number) => `${Math.floor(secs / 60)}:${String(Math.floor(secs % 60)).padStart(2, "0")}`;
/** A song by itself, and not the album that is called the same. */
const isSingle = (s: Sleeve) => s.id[0] === "s" || s.id[0] === "t";
/** What Music is playing for its owner; and the same once they have let the room hear it. */
const isNow = (s: Sleeve) => s.id[0] === PLAYING_NOW;
const isShared = (s: Sleeve) => s.id[0] === SHARED;
const plays = (on: OnPlayer) => on.needle === "down" || on.needle === "coming";
const inFull = (s: Sleeve) => [s.title, isSingle(s) && "the song", s.by].filter(Boolean);
/** The same for the same record, so that it always stands a little crooked in its own way. */
const chance = (id: string, n: number) => {
  let h = 7 + n * 131;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return (h % 997) / 997;
};

// ---------------------------------------------------------------- one record

/** Its cover, or a paper sleeve with the name written on it: also while the cover is on its way. */
const Face = memo(function Face({ sleeve, big = false }: { sleeve: Sleeve; big?: boolean }) {
  const [seen, setSeen] = useState(false);
  const [none, setNone] = useState(false);
  const url = coverUrl(sleeve.id, big);
  const [tries, setTries] = useState(0);
  useLayoutEffect(() => (setSeen(false), setNone(false), setTries(0)), [url]);
  // (a picture does not say why it did not come: it is asked for a few times more, less and less often)
  useEffect(() => {
    if (!none || tries > 3) return;
    const t = setTimeout(() => (setNone(false), setTries(tries + 1)), 3000 * 2 ** tries);
    return () => clearTimeout(t);
  }, [none, tries]);
  return (
    <span className={`face ${isSingle(sleeve) ? "single" : ""} tint${Math.floor(chance(sleeve.id, 3) * 5)}`}>
      <span className="face-name">{sleeve.title}</span>
      <span className="face-hole" />
      {!none && <img key={url} src={url} alt="" loading="lazy" decoding="async" draggable={false} className={seen ? "seen" : ""} onLoad={() => setSeen(true)} onError={() => setNone(true)} />}
    </span>
  );
});

const Standing = memo(function Standing({ sleeve, pull }: { sleeve: Sleeve; pull: (s: Sleeve) => void }) {
  return (
    <li className="standing" style={{ "--lean": `${(chance(sleeve.id, 1) - 0.5) * 2.6}deg`, "--stand": `${Math.round(chance(sleeve.id, 2) * 7)}px` } as React.CSSProperties}>
      <button onClick={() => pull(sleeve)} data-sleeve={sleeve.id} aria-label={inFull(sleeve).join(", ")} title={inFull(sleeve).join("\n")}>
        <Face sleeve={sleeve} />
        <span className="standing-name">
          <span>{isNow(sleeve) ? "on in Music now" : sleeve.title}</span>
        </span>
      </button>
    </li>
  );
});

// ---------------------------------------------------------------- what is on

/** A button that goes away while it has the focus hands it on, and not to the whole page: to the first of `to` that is there, or to its neighbour. */
function useHandOver(box: RefObject<HTMLElement | null>, ...to: string[]) {
  const had = !!box.current?.contains(document.activeElement);
  useLayoutEffect(() => {
    const it = box.current;
    if (!had || !it || it.contains(document.activeElement)) return;
    [...to, "button"].map((s) => it.querySelector<HTMLElement>(s)).find(Boolean)?.focus({ preventScroll: true });
  });
}

/** What is on, and everything that can be done about it. It stays at the top, however far somebody looks through the crate. */
function OnNow({ on, open }: { on: OnPlayer; open?: () => void }) {
  const names = useStore((s) => s.people);
  const me = useStore((s) => s.me);
  const [, look] = useState(0);
  useEffect(() => {
    if (on.needle !== "down") return;
    const t = setInterval(() => look((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [on.needle]);
  const who = on.by === me ? "you" : names?.[on.by].name;
  const at = into(on);
  const state =
    on.needle === "coming" ? "the arm is coming down" : on.needle === "up" ? "the needle is up" : on.needle === "over" ? "it has played to the end" : on.song.secs ? `${minutes(at)} of ${minutes(on.song.secs)}` : "";
  return (
    <section className={`on-now ${plays(on) ? "plays" : ""}`} aria-label="on the record player">
      {/* (the record that has been pulled out is there to be seen already) */}
      {open && (
        <button className="on-now-disc" onClick={open} aria-label={`look at ${on.sleeve.title}`}>
          <Disc sleeve={on.sleeve} />
        </button>
      )}
      <div className="on-now-words">
        <b>{on.song.name}</b>
        {open && <span>{[on.song.by, on.sleeve.title !== on.song.name && on.sleeve.title].filter(Boolean).join(" · ")}</span>}
        <small>{[state, on.came ? "came by itself" : who && `${who} put it on`].filter(Boolean).join(" · ")}</small>
      </div>
      <div className="on-now-do">
        <Press name="the song before" icon="songBefore" can={on.back} press={() => ask({ do: "back" })} />
        <Press name={plays(on) ? "pause" : "play"} icon={plays(on) ? "pause" : "go"} can={plays(on) || on.again} once press={() => ask({ do: plays(on) ? "lift" : "lower" })} />
        <Press name="next song" icon="songAfter" can={on.next} press={() => ask({ do: "skip" })} />
        <Loudness />
      </div>
      <small className="on-now-there">
        <span>heard here in the room; Music itself stays silent</span>
        <GoesOn />
      </small>
    </section>
  );
}
/** (One that can do nothing just now stays where it is, and keeps the focus. `once`: a double click is one press.) */
function Press({ name, icon, can, once = false, press }: { name: string; icon: string; can: boolean; once?: boolean; press: () => void }) {
  const last = useRef(-Infinity);
  const go = () => {
    const again = once && performance.now() - last.current < 350;
    if (!can || again) return;
    last.current = performance.now();
    press();
  };
  return (
    <button className="on-now-press" aria-label={name} title={name} aria-disabled={!can || undefined} onKeyDown={(e) => e.repeat && e.key === "Enter" && e.preventDefault()} onClick={go}>
      <Icon name={icon} size={20} />
    </button>
  );
}

/** When what they have put on is over: does more follow by itself? One switch, for both of them. */
function GoesOn() {
  const ends = useMusic((m) => m.ends);
  return (
    <button className="goes-on" role="switch" aria-checked={!ends} title={ends ? "the music ends with this record" : "when this record is over, more like it follows"} onClick={() => ask({ do: "endless", on: ends })}>
      <i aria-hidden="true" />
      the music goes on
    </button>
  );
}

const lever = (on: OnPlayer) => (plays(on) ? "lift the needle" : on.needle === "over" ? "play it again" : "lower the needle");

function Loudness() {
  const loud = useMusic((m) => m.loud);
  return (
    <label className="loud">
      <span>how loud, for you alone</span>
      <input type="range" min={0} max={100} value={Math.round(loud * 100)} onChange={(e) => howLoud(Number(e.target.value) / 100)} style={{ "--full": `${loud * 100}%` } as React.CSSProperties} />
    </label>
  );
}

/** The record itself, with its cover for a label. */
const Disc = ({ sleeve }: { sleeve: Sleeve }) => (
  <span className="disc" aria-hidden="true">
    <span className="disc-label">
      <Face sleeve={sleeve} />
    </span>
  </span>
);

/** While the player is put away and a record plays, this is on the drawer's button: small, and turning. */
export function useInTheDrawer(): OnPlayer | null {
  const away = useStore((s) => whereIsIt(s.doc) !== "out");
  const on = useMusic((m) => m.on);
  return away && on && plays(on) ? on : null;
}
export const InTheDrawer = ({ on }: { on: OnPlayer }) => (
  <i className="in-the-drawer plays">
    <Disc sleeve={on.sleeve} />
  </i>
);

/** Put the player away or get it out: for both of them, like all the furniture, and whatever plays goes on. */
function PlayerAway() {
  const where = useStore((s) => whereIsIt(s.doc));
  if (!where) return null;
  return (
    <button className="soft player-away" onClick={() => putPlayer(where === "out" ? "away" : "out")}>
      {where === "out" ? "put it in the drawer" : "put it on the table"}
    </button>
  );
}

// ---------------------------------------------------------------- one that has been pulled out

/** What is on it. Only when the room says so is it not there any more; when it cannot be asked, that is tried again. */
function useSongs(sleeve: Sleeve) {
  const [found, setFound] = useState<{ id: string; out: PulledOut | null }>({ id: "", out: null });
  const known = isNow(sleeve) || isShared(sleeve); // (that is one song, and it is on the sleeve)
  useEffect(() => {
    if (known) return;
    let here = true;
    let t: ReturnType<typeof setTimeout>;
    let fails = 0;
    const load = async () => {
      const r = await fetch(`/api/music/sleeve/${encodeURIComponent(sleeve.id)}`).catch(() => null);
      const out = r?.ok ? ((await r.json().catch(() => null)) as PulledOut | null) : null;
      if (!here) return;
      if (out || r?.status === 404) return setFound({ id: sleeve.id, out });
      t = setTimeout(() => void load(), Math.min(15_000, 1500 * 2 ** fails++));
    };
    void load();
    return () => {
      here = false;
      clearTimeout(t);
    };
  }, [sleeve.id, known]);
  const mine = found.id === sleeve.id;
  return { songs: mine && found.out ? found.out.songs : [], page: mine ? found.out?.page : undefined, gone: mine && !found.out };
}

/**
 * Music goes on by itself while its owner is looking at what it plays. What they are asked is always whether the room may
 * hear the song that is on: so the sleeve they look at is always that one.
 */
function useNow(sleeve: Sleeve, turnTo: (s: Sleeve) => void) {
  const [past, setPast] = useState(false);
  const now = isNow(sleeve);
  useEffect(() => {
    if (!now) return;
    let here = true;
    const look = async () => {
      const r = document.hidden ? null : await fetch(`/api/music/sleeve/${PLAYING_NOW}`).catch(() => null);
      const p = r?.status === 200 ? ((await r.json().catch(() => null)) as PulledOut | null) : null;
      if (!here) return;
      if (p || r?.status === 204) setPast(!p); // (204: it is playing nothing)
      if (p && p.sleeve.id !== sleeve.id) turnTo(p.sleeve);
    };
    void look();
    const t = setInterval(() => void look(), 2000);
    return () => {
      here = false;
      clearInterval(t);
    };
  }, [sleeve.id, now]);
  return now && past;
}

/** Music has just gone on to this one by itself: whoever presses in that moment still means the one before. */
function useFresh(sleeve: Sleeve) {
  const [old, setOld] = useState(sleeve.id);
  useEffect(() => {
    const t = setTimeout(() => setOld(sleeve.id), 700);
    return () => clearTimeout(t);
  }, [sleeve.id]);
  return isNow(sleeve) && old !== sleeve.id;
}

function Pulled({ sleeve, back, turnTo }: { sleeve: Sleeve; back: () => void; turnTo: (s: Sleeve) => void }) {
  const on = useMusic((m) => m.on);
  const first = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useHandOver(box);
  const them = useStore((s) => (s.me ? s.people?.[other(s.me)].name : null));
  const { songs, page, gone } = useSongs(sleeve);
  const past = useNow(sleeve, turnTo);
  useEffect(() => first.current?.focus({ preventScroll: true }), []);
  const shared = isShared(sleeve);
  // (once the room may hear it, it has a sleeve of its own, and another one for every song that follows)
  const next = on && isShared(on.sleeve) && plays(on) && (shared || isNow(sleeve)) && on.sleeve.id !== sleeve.id ? on.sleeve : null;
  useEffect(() => {
    if (next) turnTo(next);
  }, [next?.id]);
  const isOn = !!on && on.sleeve.id === sleeve.id;
  const turns = isOn && plays(on);
  const put = (song: number) => ask({ do: "put", sleeve: sleeve.id, song });
  const fresh = useFresh(sleeve);
  // (the one that was there when the button went down, by finger or by key: that is the one they mean)
  const held = useRef("");
  const [says, press] = turns
    ? ["lift the needle", () => ask({ do: "lift" })]
    : shared
      ? isOn && on.again
        ? [lever(on), () => ask({ do: "lower" })]
        : [null, () => {}] // (it cannot be taken out of the crate once more)
      : isNow(sleeve)
        ? [past ? null : `let ${them ?? "the room"} hear it too`, () => put(0)]
        : [gone ? null : "put it on", () => put(0)];
  return (
    <div ref={box} className="pulled">
      <div className="panel-head">
        <button className="ghost" onClick={back} aria-label="back to the crate">
          <Icon name="back" />
        </button>
        <h2>{sleeve.title}</h2>
      </div>
      {on && <OnNow on={on} {...(isOn ? {} : { open: () => turnTo(on.sleeve) })} />}
      <div className={`pulled-out ${turns ? "plays" : ""}`}>
        <Disc sleeve={sleeve} />
        <Face sleeve={sleeve} big />
      </div>
      {sleeve.by && <p className="pulled-by">{sleeve.by}</p>}
      {page && <AtApple page={page} />}
      {says ? (
        <button
          ref={first}
          className="solid wide"
          aria-disabled={fresh || undefined}
          onPointerDown={() => (held.current = sleeve.id)}
          onPointerCancel={() => (held.current = "")}
          onKeyDown={(e) => {
            if (e.key !== "Enter" && e.key !== " ") return;
            if (!e.repeat) held.current = sleeve.id;
            else if (e.key === "Enter") e.preventDefault(); // (it would press again and again)
          }}
          onClick={(e) => {
            const meant = held.current || sleeve.id;
            held.current = "";
            if (!fresh && e.detail !== 2 && !(isNow(sleeve) && meant !== sleeve.id)) press();
          }}
        >
          {says}
        </button>
      ) : (
        <p className="hint">{past ? "Music is not playing that any more." : shared && isOn ? "It is not in the library, so only Music itself can start it again." : "It is not there any more."}</p>
      )}
      {songs.length > 0 && (
        <ol className="songs">
          {songs.map((s, i) => (
            <li key={i} className={isOn && on.n === i && on.needle !== "over" ? "is-on" : ""}>
              <button onClick={() => put(i)} aria-label={`put it on from ${s.name}`} aria-current={isOn && on.n === i ? "true" : undefined}>
                <span className="song-no">{i + 1}</span>
                <span className="song-name">
                  {s.name}
                  {s.by !== sleeve.by && <small>{s.by}</small>}
                </span>
                <span className="song-secs">{s.secs ? minutes(s.secs) : ""}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- the crate

interface Shown {
  /** what was asked for, and whether this is the answer to it yet */
  key: string;
  ready: boolean;
  sleeves: Sleeve[];
  /** how many there are altogether */
  of: number;
  /** why there are none, or why there may be more than these */
  trouble: Trouble | null;
}

const howMany = (sleeves: Sleeve[]) => sleeves.filter((s) => !isNow(s)).length;

/**
 * Some of the records, and more of them as somebody goes on looking. What has been found stays where it is when the room
 * cannot be asked for a moment: it is tried again, less and less often.
 */
function useCrate(shelf: Shelf, q: string) {
  const key = `${shelf}\n${q}`;
  const [crate, setCrate] = useState<Shown>({ key, ready: false, sleeves: [], of: 0, trouble: null });
  // where to go on, when somebody goes further back: that counts once, and not again when they come back to this shelf
  const goOn = useRef(0);
  const [asked, setAsked] = useState(0);
  const now = useRef(crate);
  now.current = crate;
  useEffect(() => {
    let here = true;
    let t: ReturnType<typeof setTimeout>;
    let fails = 0;
    let looks = 0;
    const load = async (from: number) => {
      const c: Crate | null = await fetch(`/api/music/crate?shelf=${shelf}&q=${encodeURIComponent(q)}&from=${from}`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
      if (!here) return;
      const have = now.current.key === key && now.current.ready ? now.current : null;
      const again = (from: number, ms: number) => void (t = setTimeout(() => void load(from), ms));
      if (c?.state === "looking") {
        // (also when the room has just been started again: it is getting them out once more)
        if (!have) setCrate({ key, ready: false, sleeves: [], of: 0, trouble: null });
        return again(0, 500);
      }
      if (c?.state !== "ready") {
        const trouble = c ? c.state : "away";
        setCrate(have ? { ...have, trouble } : { key, ready: false, sleeves: [], of: 0, trouble });
        return again(from, Math.min(15_000, 2000 * 2 ** fails++));
      }
      if (from && !have) return void load(0);
      fails = 0;
      const was = (have?.sleeves ?? []).filter((s) => !isNow(s) || from);
      const [first, second] = from ? [was, c.sleeves] : [c.sleeves, was];
      const sleeves = [...first, ...second.filter((s) => !first.some((f) => f.id === s.id))];
      // (a page after the last of them with nothing new on it is the end, whatever was counted)
      const end = from >= howMany(was) && sleeves.length === was.length;
      setCrate({ key, ready: true, sleeves, of: from && end ? 0 : c.of, trouble: null });
      if (c.more && ++looks < 6) again(0, 1500);
    };
    // (while somebody types, once they have stopped for a moment)
    const from = goOn.current;
    goOn.current = 0;
    t = setTimeout(() => void load(from), q && !from ? 180 : 0);
    return () => {
      here = false;
      clearTimeout(t);
    };
  }, [key, asked]);
  const further = () => {
    goOn.current = crate.key === key ? howMany(crate.sleeves) : 0;
    setAsked((n) => n + 1);
  };
  const again = useRef(() => setAsked((n) => n + 1)).current;
  return { crate, further, again };
}

// where somebody was in the crate, for when they come back to it
let wasAt: { shelf: Shelf; q: string } = { shelf: "lately", q: "" };

export function Records() {
  const on = useMusic((m) => m.on);
  const of = useMusic((m) => m.of);
  const owner = useStore((s) => s.people?.[of].name) ?? "whoever has it";
  const [shelf, setShelf] = useState(wasAt.shelf);
  const [q, setQ] = useState(wasAt.q);
  const [pulled, setPulled] = useState<Sleeve | null>(null);
  // (what is wrong with one record is not said under another that has been pulled out)
  const trouble = useMusic((m) => {
    const other = (id?: string) => !!pulled && pulled.id !== id;
    if (m.no && !(m.no === "past" && other(m.about))) return m.no;
    return m.trouble === "wont" && other(m.on?.sleeve.id) ? null : m.trouble;
  });
  const from = useRef<{ id: string; strip: boolean } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const onNow = useRef<string | undefined>(undefined);
  onNow.current = on?.sleeve.id;
  const { crate, further, again } = useCrate(shelf, q.trim());
  const far = useFar(q.trim());
  // (what Music plays for its owner may be something else by now, when a record is put back or they return from Music)
  const was = useRef(pulled);
  useEffect(() => {
    if (was.current && !pulled) again();
    was.current = pulled;
  }, [pulled]);
  useEffect(() => {
    const look = () => document.hidden || again();
    for (const e of ["focus", "visibilitychange"]) window.addEventListener(e, look);
    return () => {
      for (const e of ["focus", "visibilitychange"]) window.removeEventListener(e, look);
    };
  }, []);
  wasAt = { shelf, q };

  const pullFrom = (strip: boolean) => (s: Sleeve) => {
    from.current = { id: s.id, strip };
    setPulled(s);
  };
  const pull = useRef(pullFrom(false)).current;
  // back in the crate, at the record that was pulled out
  useLayoutEffect(() => {
    const panel = box.current?.closest(".panel");
    if (pulled) return void panel?.scrollTo(0, 0);
    if (!from.current) return;
    const { id, strip } = from.current;
    const it = strip ? null : box.current?.querySelector<HTMLElement>(`[data-sleeve="${CSS.escape(id)}"]`);
    panel?.scrollTo(0, 0);
    const strips = () => box.current?.querySelector<HTMLElement>(".on-now-disc") ?? box.current?.querySelector<HTMLElement>("button");
    (it ?? strips())?.focus({ preventScroll: true });
    // (unless it was put on: then what is on is worth seeing, and that is at the top)
    if (id !== onNow.current) it?.scrollIntoView({ block: "nearest" });
    from.current = null;
  }, [pulled]);
  const end = useRef<HTMLButtonElement>(null);
  // Whoever goes through the crate with the keys stays where they were when it is filled again. The button at its end hands
  // on to the last sleeve before it, so that the next step is the first of the new ones; what Music was playing, to the
  // record player (once the room hears it, it is not in the crate); any other sleeve, to the first of those found instead.
  const at = document.activeElement as HTMLElement | null;
  const last = at && at === end.current ? [...box.current!.querySelectorAll<HTMLElement>(".standing button")].at(-1)?.dataset.sleeve : null;
  const best = last ? [`[data-sleeve="${CSS.escape(last)}"]`] : at?.dataset?.sleeve?.[0] === PLAYING_NOW ? [".on-now-disc"] : [];
  useHandOver(box, ...best, ".standing button", ".crate-find input");
  useEffect(() => {
    if (!end.current) return;
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && further(), { rootMargin: "300px" });
    io.observe(end.current);
    return () => io.disconnect();
  }, [crate.sleeves, crate.of, pulled]);

  const words = trouble ?? crate.trouble;
  // (nothing can be looked for, and somebody has to do something about it first)
  const shut = !crate.ready && (crate.trouble === "nowhere" || crate.trouble === "none" || crate.trouble === "ask" || crate.trouble === "refused");
  // (only the one whose Mac it is can do something about this)
  const me = useStore((s) => s.me);
  const blends = useMusic((m) => m.blends && m.of === me);
  const says = words ? (
    <p className={words === "nowhere" ? "hint" : "hint warn"} role="status">
      {troubleIn(words, owner)}
    </p>
  ) : (
    blends && <p className="hint">Music blends the end of a song into the next one, so it stops early here. To hear songs to the end, turn off Song Transitions in Music's settings, under Playback.</p>
  );
  if (pulled)
    return (
      <div ref={box} className="records">
        <Pulled sleeve={pulled} back={() => setPulled(null)} turnTo={setPulled} />
        {says}
      </div>
    );
  const have = howMany(crate.sleeves);
  return (
    <div ref={box} className="records">
      <div className="panel-head">
        <button className="ghost" onClick={() => set({ panel: "drawer" })} aria-label="back to the drawer">
          <Icon name="back" />
        </button>
        <h2>records</h2>
        <PlayerAway />
      </div>
      {on && <OnNow on={on} open={() => pullFrom(true)(on.sleeve)} />}
      {says}
      {!shut && !canPlay() && (
        <p className="hint warn">
          {isSecureContext
            ? "This browser is too old to play a record. Safari can from version 26, and Chrome, Edge and Firefox of today can too."
            : "A browser only plays records on a page whose address begins with https, and this one's does not."}
        </p>
      )}
      {!shut && (
        <>
          <div className="crate-find">
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="look for a song, an album, somebody" aria-label="look for a record" enterKeyHint="search" autoComplete="off" spellCheck={false} />
          </div>
          {!q.trim() && (
            <div className="shelves" role="group" aria-label="which records">
              {SHELVES.map((s) => (
                <button key={s} aria-pressed={shelf === s} onClick={() => setShelf(s)}>
                  {SHELF_NAMES[s]}
                </button>
              ))}
            </div>
          )}
          {!crate.ready && !crate.trouble ? (
            <p className="hint" role="status">
              Getting the records out. The first time that takes a moment.
            </p>
          ) : (
            crate.sleeves.length > 0 && (
              <ul className="crate">
                {crate.sleeves.map((s) => (
                  <Standing key={isNow(s) ? PLAYING_NOW : s.id} sleeve={s} pull={pull} />
                ))}
                {/* the board goes on to the end of the row */}
                {have >= crate.of && Array.from({ length: (3 - (crate.sleeves.length % 3)) % 3 }, (_, i) => <li key={i} className="standing" aria-hidden="true"><span className="standing-name" /></li>)}
              </ul>
            )
          )}
          {crate.ready && have < crate.of && (
            <button ref={end} className="soft further" onClick={further}>
              further back in the crate
            </button>
          )}
          {crate.ready && !have && <p className="hint only">{q.trim() ? `Nothing in ${owner}'s own library is called that.` : "Nothing here yet. Look for a song, and it comes from Apple Music."}</p>}
          {far && crate.ready && have >= crate.of && <FromApple found={far} stand={(s) => <Standing key={s.id} sleeve={s} pull={pull} />} />}
        </>
      )}
    </div>
  );
}

/** Among the small notices: a browser that wants to be touched before it plays anything. */
export function RecordNotice() {
  const blocked = useMusic((m) => m.blocked && m.on?.needle === "down");
  return blocked ? <button className="notice tap">tap to hear the record</button> : null;
}
