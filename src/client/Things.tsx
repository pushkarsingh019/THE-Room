// What each thing in the room looks like.
import { memo, useEffect, useRef, useState } from "react";
import type { Obj, UserId } from "../shared/doc";
import type { Bubble } from "../shared/protocol";
import { faceOf, setCam, setMic } from "./call";
import { useLive } from "./frames";
import { ActivityIcon, Art, Icon, isBuiltIn } from "./icons";
import { canCut } from "./lifelike/cut/cutter";
import { worn } from "./lifelike/look";
import { TABLE_EDGE, wordsAt } from "./lifelike/seat-place";
import { onSofa, useSatDown } from "./lifelike/whereis";
import { PieceThumb } from "./lifelike/pieces/Pic";
import { airAt } from "./lifelike/scene";
import { onSky, skyPicture } from "./lifelike/skies-now";
import { SharedWindow } from "./SharedWindow";
import { useSkies } from "./Shell";
import { inkOn } from "./sky";
import { change, follow, get, isFresh, isHere, noticed, onRefused, pinBubble, presence, sit, useStore, zoomAt, type State } from "./store";
import { Candle } from "./wall/Candle";
import { Boxed } from "./kavad/Kavad";
import { Note, Photo } from "./wall/Paper";
import { Sticker, StickerThumb } from "./wall/Sticker";

function peerHas(s: State, user: UserId, key: "mic" | "typing"): boolean {
  for (const k in s.peers) {
    const p = s.peers[k]!;
    if (p.user === user && p[key]) return true;
  }
  return false;
}

function firstPeerSession(s: State, user: UserId): string | null {
  for (const k in s.peers) {
    const p = s.peers[k]!;
    if (p.user === user) return p.session;
  }
  return null;
}

// ---------------------------------------------------------------- faces

const Tile = memo(function Tile({ obj }: { obj: Obj }) {
  const user = obj.props.user as UserId;
  const me = useStore((s) => s.me);
  const person = useStore((s) => s.people?.[user]);
  const mine = me === user;
  const here = useStore((s) => isHere(user, s));
  const stream = useStore((s) => (mine ? s.local : (s.remote[faceOf(s, user) ?? ""] ?? null)));
  const camOn = useStore((s) => (mine ? s.cam && !s.camHeld : !!faceOf(s, user)));
  const micOn = useStore((s) => (mine ? s.mic && !s.micHeld : peerHas(s, user, "mic")));
  const rear = useStore((s) => mine && s.rear);
  const camActive = useStore((s) => (mine ? s.cam || s.camPending : false));
  const micActive = useStore((s) => (mine ? s.mic || s.micPending : false));
  const theirSession = useStore((s) => (mine ? null : firstPeerSession(s, user)));
  const following = useStore((s) => !!s.following && s.peers[s.following]?.user === user);
  const seated = useStore((s) => s.seated[user]);
  const sofa = useStore((s) => onSofa(s, user));
  const satDown = useSatDown(user);
  const skies = useSkies();
  const late = skies ? Math.max(0, 1 - airAt(skies[user].hour).power) : 1;
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const el = video.current;
    if (!el) return;
    const kick = () => {
      if (el.srcObject !== stream) el.srcObject = stream;
      if (stream) void el.play().catch(() => {});
    };
    kick();
    if (!stream) return;
    stream.addEventListener("addtrack", kick);
    return () => stream.removeEventListener("addtrack", kick);
  }, [stream, camOn]);

  const live = useLive(video, stream, camOn);

  if (!person) return null;
  // Whoever is on the sofa is not in their window: that shows only their sky, also while they cannot be seen on the sofa for
  // a moment. (It would show their whole room, which they have not chosen.) It also does while no picture is coming: a face
  // that has stopped moving is not somebody who is there.
  const showVideo = live && !sofa;
  return (
    <div className={`tile ${here ? "here" : "away"} ${mine ? "mine" : ""} ${showVideo ? "live" : ""}`} style={{ ["--who" as any]: person.color, ["--on-who" as any]: inkOn(person.color), ["--voice" as any]: `var(--voice-${user}, 0)`, ["--late" as any]: late.toFixed(2) }}>
      <div className="tile-face">
        {/* what is outside their window: their own sky, at their hour */}
        <SkyPane side={user} />
        {/* your own face as in a mirror; what a phone's other camera sees, the right way round */}
        <video ref={video} className={mine && !rear ? "mirror" : ""} autoPlay playsInline muted style={{ opacity: showVideo ? 1 : 0 }} data-user={user} />
        <div className="tile-glass" />
        <div className="tile-foot">
          {mine || !theirSession ? (
            micOn && !mine && (
              <span className="tile-name">
                <Icon name="mic" />
              </span>
            )
          ) : (
            <button
              className={`tile-name ${following ? "on" : ""}`}
              data-nodrag
              title={following ? "stop following" : `see what ${person.name} is looking at`}
              aria-label={following ? "stop following" : `see what ${person.name} is looking at`}
              onClick={() => follow(following ? null : theirSession)}
            >
              {micOn && <Icon name="mic" />}
              <Icon name="eye" />
            </button>
          )}
          <span className="tile-gap" />
          {/* at the table your own head is in front of your window: your buttons are on the bar then */}
          {mine && !satDown && (
            <span className="tile-controls" data-nodrag>
              {camOn && !rear && canCut() && (
                <button aria-label={sofa ? "back to my window" : "sit at the table"} title={sofa ? "back to my window" : "sit at the table"} onClick={() => sit(!sofa)}>
                  <Icon name={sofa ? "pane" : "seat"} />
                </button>
              )}
              <button className={camActive ? "on" : ""} aria-label={camActive ? "turn camera off" : "turn camera on"} aria-pressed={camActive} onClick={() => void setCam(!camActive)}>
                <Icon name={camOn ? "cam" : "camOff"} />
              </button>
              <button className={micActive ? "on" : ""} aria-label={micActive ? "turn microphone off" : "turn microphone on"} aria-pressed={micActive} onClick={() => void setMic(!micActive)}>
                <Icon name={micOn ? "mic" : "micOff"} />
              </button>
            </span>
          )}
        </div>
      </div>
      <div className="tile-frame" aria-hidden />
      {mine && sofa && !seated && <NotSeen />}
      {/* somebody who is in, with the camera off, has left a light on the sill; so has who got up from the sofa */}
      {!showVideo && <div className="tile-avatar">{here && !seated && <Candle obj={obj} mine={mine} />}</div>}
      <div className="tile-plate">
        <span className="tile-hand">{person.name}</span>
        <Hour user={user} mine={mine} name={person.name} />
      </div>
    </div>
  );
});

/** You are on the sofa, and cannot be seen there: said to you alone, and only when it is more than a moment. */
const NotSeen = memo(function NotSeen() {
  const [long, setLong] = useState(false);
  useEffect(() => {
    const t = setTimeout(setLong, 4000, true);
    return () => clearTimeout(t);
  }, []);
  return long ? <div className="tile-unseen">looking for you in your picture</div> : null;
});

/** Their sky, the same picture that is outside the big window on their side of the room. */
const SkyPane = memo(function SkyPane({ side }: { side: UserId }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const draw = (which: UserId) => {
      const g = which === side && ref.current?.getContext("2d");
      if (g) g.drawImage(skyPicture(side), 0, 0, g.canvas.width, g.canvas.height);
    };
    draw(side);
    return onSky(draw);
  }, [side]);
  return <canvas ref={ref} className="tile-sky" width={1024} height={768} aria-hidden />;
});

/** What time it is there, written on the wall above the window; only when the two of you are at different hours. */
const Hour = memo(function Hour({ user, mine, name }: { user: UserId; mine: boolean; name: string }) {
  const skies = useSkies();
  if (!skies?.apart) return null;
  return (
    <span className={`hour hour-${user}`}>
      {/* (a long name is on the wall already, right beside it) */}
      <b>{skies[user].clock}</b> {mine ? "here" : name.length > 11 ? "there" : `where ${name} is`}
    </span>
  );
});

/** What the two of you type, under each window. It lies over whatever hangs there: it is only up for a few seconds. */
export const Words = memo(function Words() {
  const a = useStore((s) => s.doc?.objects["tile-a"]);
  const b = useStore((s) => s.doc?.objects["tile-b"]);
  return (
    <div className="words">
      {a && <Bubbles user="a" obj={a} />}
      {b && <Bubbles user="b" obj={b} />}
    </div>
  );
});

const Bubbles = memo(function Bubbles({ user, obj }: { user: UserId; obj: Obj }) {
  const sofa = useStore((s) => onSofa(s, user));
  const left = useStore((s) => wordsAt(s, user).left);
  const width = useStore((s) => wordsAt(s, user).width);
  const bubbles = useStore((s) => s.bubbles);
  const typing = useStore((s) => s.me !== user && peerHas(s, user, "typing"));
  const mine = bubbles.filter((b) => b.user === user);
  if (!mine.length && !typing) return null;
  // under their window; or, when they are at the table, on the table in front of them, never over their face
  const place = sofa ? { left, width, top: TABLE_EDGE + 14 } : { left: obj.x - obj.w * 0.15, width: obj.w * 1.3, top: obj.y + obj.h + 54 };
  const pin = (b: Bubble, i: number) => pinBubble(b, { x: obj.x + obj.w / 2, y: obj.y + obj.h + 150 + i * 30 });
  return (
    <div className="bubbles" data-ui data-from={user} style={place}>
      {mine.map((b, i) => (
        <div className="bubble" key={b.id}>
          <span>{b.text}</span>
          <button title="keep this as a note" aria-label="keep this as a note" onClick={() => pin(b, i)}>
            <Icon name="pin" />
          </button>
        </div>
      ))}
      {typing && (
        <div className="bubble typing" aria-label="typing">
          <i />
          <i />
          <i />
        </div>
      )}
    </div>
  );
});

// ---------------------------------------------------------------- activities (chess, video, and whatever comes later)

const ActivityFrame = memo(function ActivityFrame({ obj }: { obj: Obj }) {
  const id = String(obj.props.activity);
  const info = useStore((s) => s.activities.find((a) => a.id === id));
  const actOrigin = useStore((s) => s.actOrigin);
  const build = useStore((s) => s.build);
  const look = useStore((s) => s.doc?.look);
  const clock = useStore((s) => s.clock);
  const frame = useRef<HTMLIFrameElement>(null);
  const ready = useRef(false);
  const lastClock = useRef(clock);
  const [title, setTitle] = useState<string | null>(null);
  // (these come from the room's second address, which is easily forgotten when the first one is opened to the world. One that
  // was added later may never say a word, and be fine.)
  const [silent, setSilent] = useState(false);
  const lit = useStore((s) => s.lit);
  const state = obj.props.state;
  const latest = () => get().doc?.objects[obj.id]?.props.state ?? {};
  const told = useRef<Record<string, any>>({}); // the state the frame was last given, so that it can be told just what has changed since
  const heard = useRef(0); // how many of the frame's own changes have been taken in: said along with the state, so the frame knows which are in it

  const post = (msg: any) => frame.current?.contentWindow?.postMessage(msg, actOrigin);

  useEffect(() => {
    ready.current = false;
    /** Something the frame has set was not kept: give it the state as it really is, and say so. */
    const refuse = () => {
      if (!ready.current) return;
      const state = (told.current = latest());
      post({ t: "state", state, heard: heard.current, clock: get().clock, refused: true });
    };
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || e.origin !== actOrigin) return;
      const m = e.data;
      if (!m || typeof m !== "object") return;
      if (m.t === "ready") {
        const s = get();
        ready.current = true;
        setSilent(false);
        heard.current = 0;
        told.current = latest();
        lastClock.current = s.clock;
        post({ t: "init", id: obj.id, me: s.me, people: s.people, state: told.current, heard: 0, look: s.doc && worn(s.doc.look), clock: s.clock });
      } else if (m.t === "patch" && m.patch && typeof m.patch === "object" && !Array.isArray(m.patch)) {
        const expected = m.expected && typeof m.expected === "object" && !Array.isArray(m.expected) ? m.expected : undefined;
        heard.current = m.n;
        // (however often it speaks, the room hears it 25 times a second)
        const ok = change([{ op: "patch", id: obj.id, state: m.patch, ...(expected ? { expected } : {}) }], { live: !!m.live || !expected });
        if (!ok) refuse();
      } else if (m.t === "title") {
        setTitle(typeof m.text === "string" && m.text ? m.text.slice(0, 80) : null);
      } else if (m.t === "pinch" && Number.isFinite(m.dy) && Number.isFinite(m.x) && Number.isFinite(m.y)) {
        // two fingers on a trackpad over a board bring the room closer, as they do on the wall beside it
        const el = frame.current;
        if (!el) return;
        const r = el.getBoundingClientRect();
        const k = r.width / el.offsetWidth;
        zoomAt(r.left + m.x * k, r.top + m.y * k, Math.exp(-Math.max(-80, Math.min(80, m.dy)) * 0.012));
      } else if (m.t === "point") {
        // the pointer over a frame is the frame's to know about: put it where it is in the room, like any other pointer
        const o = get().doc?.objects[obj.id];
        const el = frame.current;
        if (!m.at || !o || !el) presence({ cursor: null });
        else if (Number.isFinite(m.at.x) && Number.isFinite(m.at.y) && m.at.x >= 0 && m.at.y >= 0 && m.at.x <= el.offsetWidth && m.at.y <= el.offsetHeight) {
          const edge = el.offsetParent?.clientLeft ?? 0;
          presence({ cursor: { x: Math.round(o.x + edge + el.offsetLeft + m.at.x), y: Math.round(o.y + edge + el.offsetTop + m.at.y) } });
        }
      }
    };
    window.addEventListener("message", onMessage);
    const off = onRefused((id) => id === obj.id && refuse());
    return () => {
      window.removeEventListener("message", onMessage);
      off();
    };
  }, [obj.id, actOrigin]);

  // (counted from when the room itself is there: until then its pictures have the line, and on a slow one this waits its turn)
  useEffect(() => {
    if (!lit || !isBuiltIn(id)) return;
    const waited = setTimeout(() => setSilent(!ready.current), 10_000);
    return () => clearTimeout(waited);
  }, [lit, id]);

  useEffect(() => {
    if (!ready.current) return;
    lastClock.current = get().clock;
    const before = told.current;
    // a drawing board's state can be large: hand over only the keys that are new, different or gone
    told.current = state;
    const patch: Record<string, any> = {};
    for (const k of Object.keys(state)) if (state[k] !== before[k]) patch[k] = state[k];
    post({ t: "change", patch, gone: Object.keys(before).filter((k) => !(k in state)), heard: heard.current, clock: lastClock.current });
  }, [state]);
  useEffect(() => {
    if (ready.current && Math.abs(clock - lastClock.current) > 40) {
      lastClock.current = clock;
      post({ t: "clock", clock });
    }
  }, [clock]);
  useEffect(() => {
    if (ready.current && look) post({ t: "look", look: worn(look) });
  }, [look]);

  return (
    <div className={`activity activity-${id} ${info && isBuiltIn(id) ? "" : "later"}`}>
      <div className="activity-head">
        <span className="activity-title">{title ?? info?.name ?? id}</span>
      </div>
      {silent && <div className="activity-missing">This comes from {actOrigin}, and nothing answers there.</div>}
      {info && actOrigin ? (
        <iframe
          ref={frame}
          style={silent ? { display: "none" } : undefined}
          title={info.name}
          src={`${actOrigin}/${id}/?v=${build ?? ""}`}
          // a film may open YouTube in a window of its own; nothing in a manifest can ask for that
          sandbox={id === "video" ? "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox" : "allow-scripts allow-same-origin"}
          allow={info.allow.join("; ") || undefined}
          allowFullScreen={info.allow.includes("fullscreen")}
        />
      ) : (
        <div className="activity-missing">This one isn't in the drawer any more. It is kept safe here until it comes back.</div>
      )}
      {/* what it hangs in, lying over its edges */}
      <div className="activity-frame" aria-hidden />
    </div>
  );
});

function Unknown() {
  return (
    <div className="unknown">
      <span>something from a newer version of the room</span>
    </div>
  );
}

// ---------------------------------------------------------------- the wrapper every thing shares

export const Thing = memo(function Thing({ id, index }: { id: string; index: number }) {
  const obj = useStore((s) => s.doc?.objects[id] ?? null);
  const selected = useStore((s) => s.selected === id);
  const lifted = useStore((s) => s.dragging && s.selected === id);
  const fresh = useStore((s) => isFresh(s.fresh, id));
  const from = useStore((s) => (fresh && obj ? s.people?.[obj.by].name : null));
  // What was already in the room when you walk in settles one thing after another (not hundreds at once: only the first
  // few). What is put up from then on lands at once.
  // Worked out once, so that taking something else away later does not make it land again.
  const settling = Date.now() - (get().arrived ?? 0) < 1500 && (obj?.at ?? 0) < (get().arrived ?? 0) + get().clock;
  const { delay, atRest } = useRef({ delay: settling && index < 18 ? 380 + Math.min(index, 14) * 70 : 0, atRest: settling && index >= 18 }).current;
  if (!obj || obj.boxed) return null;
  let inner;
  switch (obj.type) {
    case "tile":
      inner = <Tile obj={obj} />;
      break;
    case "note":
      inner = <Note obj={obj} />;
      break;
    case "photo":
      inner = obj.props.kavad ? <Boxed obj={obj} /> : <Photo obj={obj} />;
      break;
    case "sticker":
      inner = <Sticker obj={obj} />;
      break;
    case "activity":
      inner = obj.props.activity === "window" ? <SharedWindow obj={obj} /> : <ActivityFrame obj={obj} />;
      break;
    default:
      inner = <Unknown />;
  }
  return (
    <div
      className={`thing thing-${obj.type} ${selected ? "selected" : ""} ${lifted ? "lifted" : ""} ${fresh ? "fresh" : ""}`}
      data-thing={obj.id}
      style={{ width: obj.w, height: obj.h, transform: `translate3d(${obj.x}px, ${obj.y}px, 0) rotate(${obj.rot}deg)`, zIndex: obj.z }}
      onPointerEnter={fresh ? () => noticed(obj.id) : undefined}
    >
      <div className="thing-body" style={atRest ? { animation: "none" } : { animationDelay: `${delay}ms` }}>
        {inner}
      </div>
      {fresh && from && <span className="fresh-tag">from {from}</span>}
    </div>
  );
});

/** A small picture of a thing, for the box. */
export const Thumb = memo(function Thumb({ obj }: { obj: Obj }) {
  const acts = useStore((s) => s.activities);
  if (obj.type === "piece") return <PieceThumb id={obj.id} />;
  if (obj.type === "photo") return <img className="thumb" src={`/assets/${obj.props.asset}`} alt="" loading="lazy" decoding="async" />;
  if (obj.type === "sticker") return <StickerThumb kind={String(obj.props.kind)} />;
  if (obj.type === "note") return <span className={`thumb note paper${obj.props.paper}`}>{String(obj.props.text).slice(0, 40)}</span>;
  if (obj.type === "activity") {
    const id = String(obj.props.activity);
    return (
      <span className="thumb emoji">
        {isBuiltIn(id) ? <Art name={id === "video" ? "watch" : id} size={42} /> : <ActivityIcon id={id} emoji={acts.find((a) => a.id === id)?.icon} size={28} />}
      </span>
    );
  }
  return <span className="thumb emoji">✦</span>;
});
