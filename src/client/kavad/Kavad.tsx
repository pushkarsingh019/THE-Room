// What is seen of all this: the button, the three lamps that count down, the box on the wall, and the box on stage, where
// its doors are opened.
import { memo, useEffect, useRef, useState } from "react";
import type { Obj, UserId } from "../../shared/doc";
import { LIMITS } from "../../shared/doc";
import { Icon } from "../icons";
import { canCut, unhurried } from "../lifelike/cut/cutter";
import { useRunner } from "../lifelike/Backdrop";
import { useSkies } from "../Shell";
import { change, get, lookCloser, noticed, now, sendNow, set, toast, useStore } from "../store";
import { Brush } from "./art/brush";
import { diya } from "./art/things";
import type { Facts } from "./facts";
import { toJpeg } from "./figure";
import { boxOf, fileOf, type Kept } from "./kept";
import { factsNow, hangUp, make, streamsNow } from "./make";
import { petals } from "./petals";
import { lettersReady, Show } from "./play";

const isKavad = (o: Obj | null | undefined) => o?.type === "photo" && !!o.props.kavad;

/** On the bar, while there is a camera on: a small painted box with its doors ajar. */
export const KavadButton = memo(function KavadButton() {
  const painted = !!useRunner();
  const seen = useStore((s) => !!s.me && (streamsNow().a || streamsNow().b) && s.phase === "in");
  const busy = useStore((s) => !!s.pose);
  if (!painted || !seen || !canCut()) return null;
  return (
    <button className="bar-btn kavad-btn" disabled={busy} onClick={() => sendNow({ t: "pose" })} aria-label="make a picture of the two of you" title="make a picture of the two of you">
      <svg width="27" height="27" viewBox="0 0 27 27" aria-hidden="true">
        <g strokeLinejoin="round" stroke="#2a1a12" strokeWidth="1.1">
          <path d="M13.500 1.200C14.300 3.500 18.600 4 19.600 7.200C21.300 6.900 22.200 7.700 22.200 9H4.800C4.800 7.700 5.700 6.900 7.400 7.200C8.400 4 12.700 3.500 13.500 1.200Z" fill="#f3b01c" />
          <path d="M5.500 9H21.500V23.500H5.500Z" fill="#ffd88a" />
          <path d="M5.500 9L1.600 7.800V25.200L5.500 23.500Z" fill="#c8315a" />
          <path d="M21.500 9L25.400 7.800V25.200L21.500 23.500Z" fill="#2b57b8" />
          <path d="M5.500 9H21.500V11.600C19.500 11.600 19.300 13 18 13C16.900 11.400 15 10.900 13.500 10.900S10.100 11.400 9 13C7.700 13 7.500 11.600 5.500 11.600Z" fill="#c42a1a" />
          <path d="M4 23.500H23V25.800H4Z" fill="#c42a1a" />
        </g>
        <circle cx="10.800" cy="17" r="2.100" fill="#7a4320" />
        <circle cx="16.200" cy="17" r="2.100" fill="#7a4320" />
        <path d="M7.200 23C7.400 20.600 9 19.700 10.800 19.700S13.300 20.400 13.500 21.200C13.700 20.400 14.400 19.700 16.200 19.700S19.600 20.600 19.800 23Z" fill="#7a4320" />
      </svg>
    </button>
  );
});

/** The box, hanging on the wall with its doors shut. */
export const Boxed = memo(function Boxed({ obj }: { obj: Obj }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [there, setThere] = useState<"" | "box" | "print">("");
  const asset = String(obj.props.asset);
  useEffect(() => {
    let gone = false;
    void boxOf(asset).then((c) => {
      if (gone || !canvas.current) return;
      if (!c) return setThere("print");
      canvas.current.width = c.width;
      canvas.current.height = c.height;
      canvas.current.getContext("2d")!.drawImage(c, 0, 0);
      setThere("box");
    });
    return () => void (gone = true);
  }, [asset]);
  return (
    <div className={`kavad-box ${there}`}>
      <i className="kavad-nail" />
      <canvas ref={canvas} aria-hidden />
      {there === "print" && <img src={`/assets/${asset}`} alt="" draggable={false} decoding="async" />}
    </div>
  );
});

// ---------------------------------------------------------------- on stage

export const KavadStage = memo(function KavadStage() {
  const pose = useStore((s) => s.pose);
  const focus = useStore((s) => (s.focus && isKavad(s.doc?.objects[s.focus]) ? s.doc!.objects[s.focus]! : null));
  // (the box takes some of what this device can do: the two of them keep their places on the sofa behind it meanwhile)
  const busy = !!pose || !!focus;
  useEffect(() => (busy ? unhurried() : undefined), [busy]);
  if (pose) return <Making key={pose.at} pose={pose} />;
  if (focus) return <FromTheWall key={focus.id} obj={focus} />;
  return null;
});

const done = () => set({ pose: null });

/** From the first lamp to the box that opens. */
function Making({ pose }: { pose: { by: UserId; at: number; mine: boolean } }) {
  const skies = useSkies();
  const [flash] = useState(() => performance.now() + pose.at - now());
  const [lit, setLit] = useState(0);
  const [facts, setFacts] = useState<Facts | null>(null);
  const [kept, setKept] = useState<Kept | null>(null);
  /** the box, as soon as it stands there */
  const [stage] = useState(() => {
    let is: (s: Show) => void = () => {};
    return { show: new Promise<Show>((r) => (is = r)), is: (s: Show) => is(s) };
  });
  const by = useStore((s) => (s.people && s.me !== pose.by ? s.people[pose.by].name : ""));
  const hung = useStore((s) => Object.values(s.doc?.objects ?? {}).find((o) => o.type === "photo" && o.props.kavad === pose.at) ?? null);
  const id = hung?.id ?? null;
  const said = useRef<Facts | null>(null);

  useEffect(() => {
    let gone = false;
    const at = (t: number, what: () => void) => setTimeout(() => gone || what(), Math.max(0, t - performance.now()));
    const timers = [1, 2, 3].map((n) => at(flash - (3 - n) * 900 - 500, () => setLit(n)));
    timers.push(
      at(flash, () => {
        said.current = skies && factsNow(pose.at, pose.by, skies);
        if (!said.current) return done();
        setLit(4);
        setFacts(said.current);
      }),
    );
    const failed = () => {
      if (gone) return;
      toast("That one didn't come out. Try once more?");
      done();
    };
    if (pose.mine)
      void make(flash, () => said.current!)
        .then((m) => {
          if (gone) return;
          if (!m) return failed();
          setKept(m);
          void stage.show.then(async (s) => {
            await s.filled;
            if (!gone && !(await hangUp(m, s))) failed();
          });
        })
        .catch((e) => {
          console.warn("no picture came of it:", e);
          failed();
        });
    // (however it went wrong, nobody is left waiting for it)
    timers.push(at(flash + (pose.mine ? 40_000 : 45_000), () => get().pose?.at === pose.at && !Object.values(get().doc?.objects ?? {}).some((o) => o.props.kavad === pose.at) && failed()));
    return () => {
      gone = true;
      timers.forEach(clearTimeout);
    };
  }, []);
  // (whoever was there when it was made has seen it)
  useEffect(() => void (id && noticed(id)), [id]);
  // the other device puts it on the wall, and it is fetched from there
  const asset = pose.mine ? null : hung?.props.asset;
  useEffect(() => {
    if (asset) void fileOf(asset).then((k) => (k ? setKept(k) : done()));
  }, [asset]);

  return (
    <>
      {lit < 4 && (
        <div className="kavad-count" data-ui data-lit={lit} role="status">
          <div>
            {[1, 2, 3].map((n) => (
              <Lamp key={n} lit={lit >= n} />
            ))}
          </div>
          <p>{by ? `${by} is making a picture of you both. Look at your camera` : "look at your cameras"}</p>
        </div>
      )}
      {facts && <Stage facts={facts} kept={kept} id={id} first held={pose.mine} ready={!!id} onShow={stage.is} close={done} />}
      {lit === 4 && <div className="kavad-flash" />}
    </>
  );
}

function Lamp({ lit }: { lit: boolean }) {
  const pics = [useRef<HTMLCanvasElement>(null), useRef<HTMLCanvasElement>(null)];
  useEffect(() => {
    [false, true].forEach((on, i) => {
      const b = new Brush(120, 130, 2, 7);
      b.at(58, 118, 0.98, 0, () => diya(b, 1, on));
      const c = pics[i]!.current!;
      c.width = b.colour.canvas.width;
      c.height = b.colour.canvas.height;
      c.getContext("2d")!.drawImage(b.colour.canvas, 0, 0);
    });
  }, []);
  return (
    <span className={`kavad-lamp ${lit ? "lit" : ""}`}>
      <canvas ref={pics[0]} />
      <canvas ref={pics[1]} />
    </span>
  );
}

function FromTheWall({ obj }: { obj: Obj }) {
  const [kept, setKept] = useState<Kept | null>(null);
  const [plain, setPlain] = useState(false);
  useEffect(() => {
    let gone = false;
    noticed(obj.id);
    void fileOf(obj.props.asset).then((k) => gone || (k ? setKept(k) : setPlain(true)));
    return () => void (gone = true);
  }, [obj.id]);
  const close = () => lookCloser(null);
  if (plain) return <Print asset={obj.props.asset} close={close} />;
  return kept && <Stage facts={kept.head.facts} kept={kept} id={obj.id} ready close={close} />;
}

/** Where it cannot be built, there is still the photo of it. */
const Print = ({ asset, close }: { asset: string; close: () => void }) => (
  <div className="lightbox" data-ui onClick={close}>
    <img src={`/assets/${asset}`} alt="" decoding="async" />
  </div>
);

interface OnStage {
  facts: Facts;
  kept: Kept | null;
  id: string | null;
  /** made just now: with petals */
  first?: boolean;
  /** it is being made on this device, for both of them: it cannot be left before it is on the wall */
  held?: boolean;
  /** it may open */
  ready: boolean;
  onShow?: (s: Show) => void;
  close: () => void;
}
function Stage({ facts, kept, id, first, held, ready, onShow, close }: OnStage) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const air = useRef<HTMLCanvasElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const [show, setShow] = useState<Show | null>(null);
  const [filled, setFilled] = useState(false);
  const [look, setLook] = useState("shut");
  const [cannot, setCannot] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const asset = useStore((s) => (id ? (s.doc?.objects[id]?.props.asset as string | undefined) : undefined));
  const slips = useStore((s) => (id ? s.doc?.objects[id]?.props.slips : undefined)) as Partial<Record<UserId, string>> | undefined;

  useEffect(() => {
    let mine: Show | null = null;
    let gone = false;
    void lettersReady().then(() => {
      if (gone || !canvas.current) return;
      try {
        mine = new Show(canvas.current, facts);
      } catch (e) {
        console.warn("the box cannot be built here:", e);
        return setCannot(true);
      }
      const s = mine;
      s.onChange = () => setLook(s.look);
      if (first) s.onOpened = () => air.current && petals(air.current);
      s.appear();
      setShow(s);
      onShow?.(s);
    });
    const size = () => mine?.want();
    addEventListener("resize", size);
    return () => {
      gone = true;
      removeEventListener("resize", size);
      mine?.destroy();
    };
  }, []);
  useEffect(() => {
    if (show && kept) void show.fill(kept.head, kept.parts).then(() => setFilled(true));
  }, [show, kept]);
  useEffect(() => {
    if (!show || !filled || !ready) return;
    // (a moment to see whose doors they are)
    const t = setTimeout(() => show.open(first), first ? 900 : 350);
    return () => clearTimeout(t);
  }, [show, filled, ready]);
  useEffect(() => show?.holds({ a: !!slips?.a, b: !!slips?.b }), [show, slips]);
  useEffect(() => show?.pull(drawer), [show, drawer]);

  /** It is shut, and goes back to its nail. */
  const leave = () => {
    if (leaving || (held && !id)) return;
    if (drawer) return setDrawer(false);
    if (!show || !id) return close();
    setLeaving(true);
    show.shut(true);
    const to = document.querySelector(`[data-thing="${CSS.escape(id)}"]`)?.getBoundingClientRect();
    const c = canvas.current!;
    const after = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 1;
    setTimeout(() => {
      if (to) {
        const r = c.getBoundingClientRect();
        const s = to.height / (r.height * show.boxTall(r.width / r.height));
        c.style.transform = `translate(${to.left + to.width / 2 - (r.left + r.width / 2)}px, ${to.top + to.height / 2 - (r.top + r.height / 2)}px) scale(${s})`;
      }
      root.current?.classList.add("gone");
    }, 620 * after);
    setTimeout(close, 1250 * after);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      e.preventDefault();
      leave();
    };
    addEventListener("keydown", key, true);
    return () => removeEventListener("keydown", key, true);
  });

  // ---- hands: drag to walk round it, pinch or roll to come closer, touch what is to open
  const down = useRef(new Map<number, { x: number; y: number }>());
  const moved = useRef(0);
  const press = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    canvas.current!.setPointerCapture(e.pointerId);
    if (!down.current.size) moved.current = 0;
    down.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const move = (e: React.PointerEvent) => {
    const was = down.current.get(e.pointerId);
    if (!was) {
      if (e.pointerType === "mouse") show?.mouse((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1);
      return;
    }
    const [dx, dy] = [e.clientX - was.x, e.clientY - was.y];
    const others = [...down.current].filter(([k]) => k !== e.pointerId).map(([, p]) => p);
    moved.current += Math.hypot(dx, dy);
    if (others[0]) show?.closer(Math.hypot(e.clientX - others[0].x, e.clientY - others[0].y) / Math.max(20, Math.hypot(was.x - others[0].x, was.y - others[0].y)));
    else if (moved.current > 5) show?.turn(dx, dy);
    down.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const up = (e: React.PointerEvent) => {
    if (!down.current.delete(e.pointerId) || down.current.size || moved.current > 5 || !show) return;
    const what = show.at(e.clientX, e.clientY);
    if (drawer) return setDrawer(false);
    if (what === "drawer" && id) return setDrawer(true);
    if (show.look === "shut") return what ? filled && show.open() : leave();
    if (what === "them") return show.look === "near" ? show.live() : show.go("near");
    if (show.look === "near") return show.go("wide");
    if (what === "a" || what === "b") return show.turnLeaves();
    if (what) return show.go("near");
    leave();
  };
  const roll = useRef<(e: WheelEvent) => void>(() => {});
  roll.current = (e) => {
    e.preventDefault();
    show?.closer(Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.006));
  };
  useEffect(() => {
    const c = canvas.current;
    const on = (e: WheelEvent) => roll.current(e);
    c?.addEventListener("wheel", on, { passive: false });
    return () => c?.removeEventListener("wheel", on);
  }, []);

  const save = async () => {
    if (!show) return;
    const file = new File([await toJpeg(await show.portrait(2560, 1600, "wide", "#4a2f20"), 0.93)], `our kavad, ${facts.a.day} ${facts.a.year}.jpg`, { type: "image/jpeg" });
    if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) return void navigator.share({ files: [file] }).catch(() => {});
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(file), download: file.name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  };

  if (cannot) return asset ? <Print asset={asset} close={close} /> : null;
  const waits = !filled || !ready;
  return (
    <div ref={root} className={`kavad-stage ${leaving ? "leaving" : ""}`} data-ui data-look={look} role="dialog" aria-label={`a painted box of ${facts.a.name} and ${facts.b.name}, ${facts.a.day}`}>
      <canvas ref={canvas} className="kavad-canvas" onPointerDown={press} onPointerMove={move} onPointerUp={up} onPointerCancel={(e) => void down.current.delete(e.pointerId)} />
      <canvas ref={air} className="kavad-air" aria-hidden />
      {first && waits && !leaving && <p className="kavad-says">painting the two of you…</p>}
      {drawer && id && <Slips id={id} facts={facts} slips={slips ?? {}} />}
      <div className="kavad-tools">
        {!waits && (
          <>
            <button onClick={() => setDrawer(!drawer)} className={drawer ? "on" : ""} aria-label="the little drawer" title="the little drawer">
              <Icon name="pencil" size={20} />
            </button>
            <button onClick={() => void save()} aria-label="keep a picture of it" title="keep a picture of it">
              <Icon name="save" size={20} />
            </button>
          </>
        )}
        {!(held && !id) && (
          <button onClick={leave} aria-label="shut it" title="shut it">
            <Icon name="close" size={20} />
          </button>
        )}
      </div>
    </div>
  );
}

/** What each of them has put in the drawer. */
function Slips({ id, facts, slips }: { id: string; facts: Facts; slips: Partial<Record<UserId, string>> }) {
  const me = useStore((s) => s.me);
  const words = useRef<string | null>(null);
  const keep = () => {
    if (me && words.current !== null && words.current.trim() !== (get().doc?.objects[id]?.props.slips?.[me] ?? "")) change([{ op: "patch", id, props: { slips: { [me]: words.current.trim() } } }]);
  };
  useEffect(() => keep, []);
  return (
    <div className="kavad-slips">
      {(["a", "b"] as const).map((u) => (
        <div key={u} className={`kavad-slip slip-${u}`}>
          {u === me ? (
            <textarea
              defaultValue={slips[u] ?? ""}
              maxLength={LIMITS.slipText}
              placeholder="a few words to find here one day…"
              aria-label="your slip of paper"
              onChange={(e) => (words.current = e.target.value)}
              onBlur={keep}
              onKeyDown={(e) => e.key !== "Escape" && e.stopPropagation()}
            />
          ) : (
            <p className={slips[u] ? "" : "none"}>{slips[u] || `nothing from ${facts[u].name} yet`}</p>
          )}
          <i>{u === me ? "you" : facts[u].name}</i>
        </div>
      ))}
    </div>
  );
}
