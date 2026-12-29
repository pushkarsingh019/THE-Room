// Everything around the room: the drawer, the typing bar, the box, and small notices.
import qrcode from "qrcode-generator";
import { KavadButton } from "./kavad/Kavad";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import type { Doc } from "../shared/doc";
import { PIECES } from "../shared/pieces";
import { parseYouTube } from "../shared/youtube";
import { setCam, setMic, soundHere, turnCameraRound, unlockAudio } from "./call";
import { footOf } from "./decorate/hands";
import { Devices } from "./Devices";
import { howTo, install, isApp, useInstallOffer } from "./handy";
import { Art, Icon, isBuiltIn } from "./icons";
import { Closer } from "./lifelike/Closer";
import { canCut } from "./lifelike/cut/cutter";
import { onSofa, useSatDown } from "./lifelike/whereis";
import { whereIsIt } from "./music/away";
import { useMusic } from "./music/music";
import { InTheDrawer, RecordNotice, Records, useInTheDrawer } from "./music/Records";
import { canShow, showWindow } from "./show";
import { EMOJI_SUGGESTIONS, PIN_NAMES } from "./stickers";
import { Thumb } from "./Things";
import { twice } from "./twice";
import {
  addActivity,
  addNote,
  addPhoto,
  addSticker,
  decorate,
  erase,
  follow,
  isHere,
  lookCloser,
  other,
  presence,
  retryIdentityReload,
  safeReload,
  say,
  seeWholeRoom,
  set,
  sit,
  takeOut,
  things,
  toast,
  useStore,
  watch,
  type Panel,
} from "./store";
import { StickerThumb } from "./wall/Sticker";

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.cssText = "position:fixed;opacity:0;pointer-events:none";
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- the bar along the bottom

/** With a mouse there is room for your buttons beside the bar, also while the drawer is open; a phone's drawer needs that room. */
const withMouse = matchMedia("(pointer: fine)").matches;

export const BottomBar = memo(function BottomBar() {
  const me = useStore((s) => s.me);
  const them = useStore((s) => (s.me ? s.people?.[other(s.me)] : null));
  const theyAreHere = useStore((s) => !!s.me && isHere(other(s.me), s));
  const panel = useStore((s) => s.panel);
  const zoomedIn = useStore((s) => s.view.zoom > s.fit * 1.03);
  const cam = useStore((s) => s.cam && !s.camHeld);
  const mic = useStore((s) => s.mic && !s.micHeld);
  const canTurn = useCanTurn();
  const playing = useInTheDrawer();
  const camActive = useStore((s) => s.cam || s.camPending);
  const micActive = useStore((s) => s.mic || s.micPending);
  const rear = useStore((s) => s.rear);
  const sofa = useStore((s) => onSofa(s, s.me));
  const satDown = useSatDown(me);
  const [text, setText] = useState("");
  const unsaid = useStore((s) => s.unsaid);
  useEffect(() => {
    if (!unsaid) return;
    setText((since) => (since ? `${unsaid} ${since}` : unsaid));
    set({ unsaid: "" });
  }, [unsaid]);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (typingTimer.current && clearTimeout(typingTimer.current)), []);
  if (!me) return null;

  const stopTyping = () => {
    if (typingTimer.current) {
      clearTimeout(typingTimer.current);
      typingTimer.current = null;
    }
    presence({ typing: false });
  };
  const send = (e: React.FormEvent) => {
    e.preventDefault();
    say(text);
    setText("");
    stopTyping();
  };
  return (
    <div className="bar" data-ui>
      {/* (a record that plays while its player is put away is in there: then the drawer opens at it) */}
      <button className={`bar-btn drawer-btn ${panel ? "on" : ""}`} onClick={() => set({ panel: panel ? null : playing ? "records" : "drawer" })} aria-expanded={!!panel} aria-label={playing ? `drawer, ${playing.song.name} is on` : "drawer"}>
        {playing ? <InTheDrawer on={playing} /> : <i className="knob" />}
        <span>drawer</span>
      </button>
      {theyAreHere && them ? (
        // (noValidate: words that came back can be more than fits in one, and are then said in parts)
        <form className="speak" noValidate onSubmit={send}>
          <input
            value={text}
            placeholder={`type to ${them.name}…`}
            aria-label={`type to ${them.name}`}
            maxLength={500}
            enterKeyHint="send"
            autoComplete="off"
            onChange={(e) => {
              const v = e.target.value;
              setText(v);
              if (typingTimer.current) clearTimeout(typingTimer.current);
              if (v) {
                presence({ typing: true });
                typingTimer.current = setTimeout(stopTyping, 5000);
              } else {
                stopTyping();
              }
            }}
            onBlur={stopTyping}
          />
          <button className="send" aria-label="send" disabled={!text.trim()}>
            <Icon name="send" />
          </button>
        </form>
      ) : (
        <div className="speak-gap">paste a link, a picture or a few words anywhere</div>
      )}
      <KavadButton />
      {zoomedIn && (
        <button className="bar-btn" onClick={seeWholeRoom} aria-label="see the whole room" title="see the whole room">
          <Icon name="whole" size={22} />
        </button>
      )}
      {/* on a phone the room opens closer in and your own face can be off the edge: its two switches are also here */}
      {(!panel || withMouse) && (
        <div className={`bar-call ${satDown || panel ? "beside" : ""}`}>
          {cam && canTurn && (
            <button aria-label="turn the camera round" title="turn the camera round" onClick={turnCameraRound}>
              <Icon name="round" size={22} />
            </button>
          )}
          {cam && !rear && canCut() && (
            <button aria-label={sofa ? "back to my window" : "sit at the table"} title={sofa ? "back to my window" : "sit at the table"} onClick={() => sit(!sofa)}>
              <Icon name={sofa ? "pane" : "seat"} size={22} />
            </button>
          )}
          <Closer />
          <button className={camActive ? "on" : ""} aria-label={camActive ? "camera off" : "camera on"} aria-pressed={camActive} onClick={() => void setCam(!camActive)}>
            <Icon name={cam ? "cam" : "camOff"} size={22} />
          </button>
          <button className={micActive ? "on" : ""} aria-label={micActive ? "microphone off" : "microphone on"} aria-pressed={micActive} onClick={() => void setMic(!micActive)}>
            <Icon name={mic ? "mic" : "micOff"} size={22} />
          </button>
        </div>
      )}
    </div>
  );
});

/** Is there another camera to turn to? (Told once the first one is on.) */
function useCanTurn(): boolean {
  const cam = useStore((s) => s.cam);
  const [can, setCan] = useState(false);
  useEffect(() => {
    if (!cam) return;
    void navigator.mediaDevices
      .enumerateDevices()
      .then((l) => setCan(l.filter((d) => d.kind === "videoinput").length > 1))
      .catch(() => {});
  }, [cam]);
  return can;
}

// ---------------------------------------------------------------- the drawer and what opens from it

export const Panels = memo(function Panels() {
  const panel = useStore((s) => s.panel);
  const tray = useRef<HTMLDivElement>(null);
  const was = useRef<Panel>(null);
  useEffect(() => {
    // from the keyboard, opening the drawer puts you in it and closing it puts you back
    if (panel && document.activeElement?.closest(".bar, .panel")) tray.current?.querySelector<HTMLElement>("button, input")?.focus();
    else if (!panel && was.current && document.activeElement === document.body) document.querySelector<HTMLElement>(".drawer-btn")?.focus({ preventScroll: true });
    was.current = panel;
  }, [panel]);
  if (!panel) return null;
  return (
    <div ref={tray} className={`panel panel-${panel}`} data-ui role="dialog" aria-label={panel}>
      {panel === "drawer" && <Drawer />}
      {panel === "stickers" && <Stickers />}
      {panel === "video" && <VideoLink />}
      {panel === "box" && <Box />}
      {panel === "device" && <Device />}
      {panel === "handy" && <Handy />}
      {panel === "records" && <Records />}
      {panel === "sound" && (
        <>
          <Back title="camera and sound" />
          <Devices />
        </>
      )}
    </div>
  );
});

function Back({ title }: { title: string }) {
  return (
    <div className="panel-head">
      <button className="ghost" onClick={() => set({ panel: "drawer" })} aria-label="back to the drawer">
        <Icon name="back" />
      </button>
      <h2>{title}</h2>
    </div>
  );
}

function Drawer() {
  const activities = useStore((s) => s.activities);
  const boxed = useStore((s) => inTheBox(s.doc).length);
  // (a room without music has no records in its drawer either, unless somebody has put a player out)
  const player = useStore((s) => !!whereIsIt(s.doc));
  const music = useMusic((m) => m.trouble !== "nowhere");
  const file = useRef<HTMLInputElement>(null);
  return (
    <div className="drawer">
      <button className="pull" onClick={() => addNote()}>
        <Art name="note" />
        <span>note</span>
      </button>
      <button className="pull" onClick={() => file.current?.click()}>
        <Art name="photo" />
        <span>photo</span>
      </button>
      <button className="pull" onClick={() => set({ panel: "stickers" })}>
        <Art name="sticker" />
        <span>sticker</span>
      </button>
      {activities.some((a) => a.id === "video") && (
        <button className="pull" onClick={() => set({ panel: "video" })}>
          <Art name="watch" />
          <span>watch</span>
        </button>
      )}
      {(music || player) && (
        <button className="pull" onClick={() => set({ panel: "records" })}>
          <Art name="records" />
          <span>records</span>
        </button>
      )}
      {activities
        .filter((a) => a.id !== "video" && a.id !== "window")
        .map((a) => (
          <button className="pull" key={a.id} onClick={() => addActivity(a)}>
            {isBuiltIn(a.id) ? <Art name={a.id} /> : <span className="pull-emoji">{a.icon}</span>}
            <span>{a.name.toLowerCase()}</span>
          </button>
        ))}
      {canShow() && activities.some((a) => a.id === "window") && (
        <button
          className="pull"
          onClick={() => {
            void showWindow(); // first: a browser only asks what to show straight after a press
            set({ panel: null });
          }}
        >
          <Art name="window" />
          <span>a window</span>
        </button>
      )}
      <button className="pull" onClick={() => decorate(true)}>
        <Art name="decorate" />
        <span>decorate</span>
      </button>
      <button className="pull" onClick={() => set({ panel: "box" })}>
        <Art name="box" />
        <span>the box{boxed ? ` · ${boxed}` : ""}</span>
      </button>
      <button className="pull" onClick={() => set({ panel: "device" })}>
        <Art name="key" />
        <span>my key</span>
      </button>
      <button className="pull" onClick={() => set({ panel: "sound" })}>
        <Art name="sound" />
        <span>camera and sound</span>
      </button>
      {!isApp() && (
        <button className="pull" onClick={() => set({ panel: "handy" })}>
          <img className="art" src="/icon.svg" alt="" />
          <span>keep it handy</span>
        </button>
      )}
      <input
        ref={file}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          for (const f of [...(e.target.files ?? [])]) void addPhoto(f);
          e.target.value = "";
        }}
      />
    </div>
  );
}

function Stickers() {
  const [emoji, setEmoji] = useState("");
  const add = (e: React.FormEvent) => {
    e.preventDefault();
    const first = [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(emoji.trim())][0]?.segment;
    if (first) addSticker(`emoji:${first}`);
    setEmoji("");
  };
  return (
    <>
      <Back title="stickers" />
      <div className="sticker-grid">
        {PIN_NAMES.map((name) => (
          <button key={name} onClick={() => addSticker(`art:${name}`)} aria-label={name}>
            <StickerThumb kind={`art:${name}`} />
          </button>
        ))}
      </div>
      <div className="emoji-row">
        {EMOJI_SUGGESTIONS.map((e) => (
          <button key={e} onClick={() => addSticker(`emoji:${e}`)} aria-label={e}>
            <StickerThumb kind={`emoji:${e}`} />
          </button>
        ))}
      </div>
      <form className="field-row" onSubmit={add}>
        <input value={emoji} onChange={(e) => setEmoji(e.target.value)} placeholder="or any emoji" aria-label="any emoji" />
        <button className="solid" disabled={!emoji.trim()}>
          add
        </button>
      </form>
    </>
  );
}

function VideoLink() {
  const [link, setLink] = useState("");
  const [bad, setBad] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const go = (value: string) => {
    const parsed = parseYouTube(value);
    if (!parsed) return setBad(!!value.trim());
    watch(parsed);
  };
  return (
    <>
      <Back title="watch together" />
      <p className="hint">Paste a YouTube link here, or anywhere in the room. It appears in the middle for both of you.</p>
      <form
        className="field-row"
        onSubmit={(e) => {
          e.preventDefault();
          go(link);
        }}
      >
        <input
          ref={input}
          value={link}
          placeholder="youtube.com/watch?v=…"
          aria-label="YouTube link"
          inputMode="url"
          onChange={(e) => {
            setLink(e.target.value);
            setBad(false);
          }}
          onPaste={(e) => {
            const pastedText = e.clipboardData.getData("text/plain");
            if (parseYouTube(pastedText)) {
              e.preventDefault();
              go(pastedText);
            }
          }}
        />
        <button className="solid" disabled={!link.trim()}>
          watch
        </button>
      </form>
      {bad && <p className="hint warn">That doesn't look like a YouTube link.</p>}
    </>
  );
}

/**
 * What the two of them made. Furniture and stickers are simply gone when they are taken away, and come from the tray and
 * the stickers again. A window nobody is showing has nothing in it to take out.
 */
const inTheBox = (doc: Doc | null) => things(doc, true).filter((o) => o.type !== "sticker" && !(o.type === "piece" && PIECES[o.props.kind]) && !(o.type === "activity" && o.props.activity === "window"));

function Bin({ asking, ask, act }: { asking: boolean; ask(): void; act(): void }) {
  const press = twice(asking, ask, act);
  return asking ? (
    <button className="danger" {...press}>
      erase for good?
    </button>
  ) : (
    <button className="ghost" {...press} aria-label="erase" title="erase (only you can, because you added it)">
      <Icon name="trash" size={16} />
    </button>
  );
}

function Box() {
  const doc = useStore((s) => s.doc);
  const boxed = useMemo(() => inTheBox(doc), [doc]);
  const me = useStore((s) => s.me);
  const people = useStore((s) => s.people);
  const [sure, setSure] = useState<string | null>(null);
  return (
    <>
      <Back title="the box" />
      {boxed.length === 0 ? (
        <p className="hint">Nothing is put away. Notes, photos and games you take out of the room wait here, and either of you can bring them back.</p>
      ) : (
        <ul className="box-list">
          {boxed.map((o) => (
            <li key={o.id}>
              <Thumb obj={o} />
              <span className="box-who">{o.by === me ? "yours" : `${people?.[o.by].name}'s`}</span>
              <button className="solid" onClick={() => takeOut(o.id, footOf)}>
                <Icon name="out" size={16} /> take out
              </button>
              {o.by === me && <Bin asking={sure === o.id} ask={() => setSure(o.id)} act={() => (erase(o.id), setSure(null))} />}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Device() {
  const meId = useStore((s) => s.me);
  const roomId = useStore((s) => s.roomId);
  const me = useStore((s) => (s.me ? s.people?.[s.me] : null));
  // (whoever has the link sees and hears what this person does, so it should not go unnoticed)
  const others = useStore((s) => Object.values(s.peers).filter((p) => p.user === s.me).length);
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    fetch("/api/link")
      .then((r) => r.json())
      .then((j) => {
        if ((j.me && meId && j.me !== meId) || (j.roomId && roomId && j.roomId !== roomId)) {
          safeReload("Your sign-in changed, and storage is full — save unsynced edits before reloading.", true);
          return;
        }
        setLink(j.link);
      })
      .catch(() => {});
  }, [meId, roomId]);
  const svg = useMemo(() => {
    if (!link) return "";
    const qr = qrcode(0, "M");
    qr.addData(link);
    qr.make();
    return qr.createSvgTag({ scalable: true, margin: 2 });
  }, [link]);
  // (a phone that opens "localhost" looks for the room in itself)
  const onlyHere = !!link && /^https?:\/\/(localhost|127\.|\[::1\])/.test(link);
  return (
    <>
      <Back title="my key" />
      <p className="hint">
        This is {me?.name}'s own way in.{" "}
        {onlyHere ? "For now the room only answers on the computer it runs on, so a phone cannot open it." : "Scan it with your phone, or open the link on another device, and that device stays signed in as you."}{" "}
        Don't share it: the other person has their own.
      </p>
      {link && (
        <>
          {!onlyHere && <div className="qr" dangerouslySetInnerHTML={{ __html: svg }} />}
          <button
            className="solid wide"
            onClick={() => {
              void copyText(link).then((ok) => {
                if (ok) {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1800);
                } else {
                  toast("Could not copy link on this device.");
                }
              });
            }}
          >
            <Icon name="copy" size={16} /> {copied ? "copied" : "copy my link"}
          </button>
        </>
      )}
      {others > 0 && (
        <p className="hint">
          {others === 1 ? "One other device is" : `${others} other devices are`} in the room as you just now. If you know nothing of {others === 1 ? "it" : "them"}, somebody has your
          link: ask whoever runs the room for a new one.
        </p>
      )}
    </>
  );
}

function Handy() {
  const offered = useInstallOffer();
  const { what, how, know, button } = useMemo(() => howTo(), []);
  return (
    <>
      <Back title="keep it handy" />
      <p className="hint">
        {what} {!offered && how}
      </p>
      {know && <p className="hint">{know}</p>}
      {offered && (
        <button className="solid wide" onClick={() => void install().then((yes) => yes && set({ panel: null }))}>
          {button}
        </button>
      )}
    </>
  );
}

// ---------------------------------------------------------------- looking closely at one thing

export const Lightbox = memo(function Lightbox() {
  const obj = useStore((s) => (s.focus ? (s.doc?.objects[s.focus] ?? null) : null));
  if (!obj || obj.props.kavad) return null; // (that one opens: kavad/Kavad.tsx)
  return (
    <div className="lightbox" data-ui onClick={() => lookCloser(null)}>
      {obj.type === "photo" ? <img src={`/assets/${obj.props.asset}`} alt="" decoding="async" /> : <div className={`note paper${obj.props.paper ?? 1} big`}>{String(obj.props.text ?? "")}</div>}
    </div>
  );
});

// ---------------------------------------------------------------- small notices

export const Notices = memo(function Notices() {
  const toastMsg = useStore((s) => s.toast);
  const phase = useStore((s) => s.phase);
  // any touch gives this device its sound back, but it is only worth asking when there is somebody to hear, and here
  const needTap = useStore((s) => s.needTap && soundHere(s) && Object.values(s.peers).some((p) => p.user !== s.me && (p.mic || p.show)));
  const storageWarning = useStore((s) => s.storageWarning);
  const cantSave = useStore((s) => s.cantSave);
  const identityFrozen = useStore((s) => s.identityFrozen);
  const followingName = useStore((s) => (s.following && s.peers[s.following] ? s.people?.[s.peers[s.following]!.user].name : null));
  const them = useStore((s) => (s.me ? s.people?.[other(s.me)]?.name : null));
  const noWay = useStore((s) => s.noWay && s.phase === "in");
  // The page is there and the room is not: it was told another address than this one, or something in front of it lets no
  // WebSocket through. Until the room answers everything is dark, so without a word it looks as if the page was broken.
  const waiting = useStore((s) => s.phase === "connecting");
  const [long, setLong] = useState(false);
  useEffect(() => {
    if (!waiting) return setLong(false);
    const t = setTimeout(() => setLong(true), 6000);
    return () => clearTimeout(t);
  }, [waiting]);
  return (
    <div className="notices" data-ui>
      {long && <div className="notice">the room does not answer yet. still trying…</div>}
      {noWay && <div className="notice">no way through to {them} yet, so no faces and no voices. still trying…</div>}
      {phase === "away" && !identityFrozen && <div className="notice">finding the room again…</div>}
      {identityFrozen ? (
        <button className="notice tap" onClick={retryIdentityReload}>
          sign-in changed while storage is full · tap to retry saving &amp; reloading
        </button>
      ) : (
        storageWarning && <div className="notice">storage is full — keep this tab open until your changes sync</div>
      )}
      {cantSave && <div className="notice">the room can't save right now. Your changes wait on this device until it can</div>}
      {needTap && (
        <button className="notice tap" onClick={unlockAudio}>
          tap to hear {them}
        </button>
      )}
      <RecordNotice />
      {followingName && (
        <button className="notice tap" onClick={() => follow(null)}>
          seeing what {followingName} sees · stop
        </button>
      )}
      {toastMsg && (
        <div className="notice" role="status" key={toastMsg.id}>
          {toastMsg.text}
        </div>
      )}
    </div>
  );
});
