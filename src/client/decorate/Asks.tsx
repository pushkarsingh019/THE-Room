// What the two of you have asked for while decorating: slips of paper stuck to the room, seen only in decorate mode.
import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { hangs, type Ask } from "../../shared/asks";
import { Icon } from "../icons";
import { useSkies } from "../Shell";
import { isCinema, now, stageCentre, undoAsk, useStore, type State } from "../store";
import { keepApart } from "./apart";
import { isUnsent, spotNow, takeDown, type Spot } from "./asking";
import { inkOf, paperAt } from "./paper";

/** The latest that were finished are open. Of the others only the first words stay out, so that a room full of them can still be seen. */
const OPEN = 2;
/** On a screen as narrow as a phone's there is room for one. */
const NARROW = 620;
/** So many letters are written smaller, on a wider slip. */
const LONG = 130;

function useNow(every: number) {
  const [t, setT] = useState(now);
  useEffect(() => {
    const timer = setInterval(() => setT(now()), every);
    return () => clearInterval(timer);
  }, [every]);
  return t;
}

/** No two slips are pinned up quite alike, and each keeps its own way of hanging. */
const tilt = (id: string) => (((id.charCodeAt(id.length - 1) + id.charCodeAt(id.length - 2)) % 7) - 3) * 0.45;

/** How far along the screen something is, in tenths: a slip is pinned as far along its own top, so it never hangs past the side of the screen. */
const along = (s: State, x: number) => Math.min(10, Math.max(0, Math.round((((x - s.view.cx) * s.view.zoom) / s.vw + 0.5) * 10)));

const hang = (x: number, y: number, over: number, lean = 0) => ({
  left: x,
  top: y,
  ["--over" as any]: `${-over * 10}%`,
  ["--pin" as any]: `${over * 10}%`,
  ["--tilt" as any]: `${lean}deg`,
});

/** From the keyboard: a button that is about to go hands on to the next one, so that nobody has to start again from the top. */
const byKey = (e: HTMLElement) => e.matches(":focus-visible");
function handOn(from: HTMLElement) {
  const own = from.closest(".ask");
  const others = [...document.querySelectorAll<HTMLElement>(".asks button:not(:disabled)")].filter((b) => b.closest(".ask") !== own);
  const next = others.find((b) => own!.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) ?? others.at(-1);
  (next ?? document.querySelector<HTMLElement>(".ask-bar input"))?.focus();
}

const Slip = memo(function Slip({ a, over, fresh, queued, paper }: { a: Ask; over: number; fresh: boolean; queued: boolean; paper: string }) {
  const who = useStore((s) => s.people?.[a.by]);
  const away = useStore((s) => s.phase !== "in");
  /** opened or folded up by hand; until then the latest are open */
  const [open, setOpen] = useState<boolean | null>(null);
  /** one of its buttons has the keyboard: it does not fold up under it */
  const [held, setHeld] = useState(false);
  const small = !(open ?? fresh) && !held;
  const own = useRef<HTMLDivElement>(null);
  // (a button that goes away while it has the keyboard does not say that it has lost it)
  useEffect(() => {
    if (held && !own.current?.contains(document.activeElement)) setHeld(false);
  });
  const unsent = away && isUnsent(a.id);
  const said = {
    waiting: unsent ? "it goes when the line is back" : queued ? "after the other one" : "one moment…",
    done: "done",
    undone: "as it was",
    coming: "on its way",
    cannot: "",
  }[a.state];
  return (
    <div
      className={`ask ${small ? "small" : ""} ${a.text.length > LONG ? "long" : ""} ask-${a.state}`}
      style={{ ...hang(a.x, a.y, over, tilt(a.id)), ["--who" as any]: who?.color, ["--words" as any]: inkOf(who?.color ?? "", paper) }}
      ref={own}
      data-ask={a.id}
      data-x={a.x}
      data-y={a.y}
      data-over={over}
      role="group"
      aria-label={`${who?.name ?? "someone"} asked`}
      onFocus={() => setHeld(!small)}
      onBlur={(e) => e.currentTarget.contains(e.relatedTarget) || setHeld(false)}
    >
      <i className="ask-pin" />
      <div className="ask-paper" data-ui>
        <button
          className="ask-words"
          dir="auto"
          aria-expanded={!small}
          title={small ? a.text : undefined}
          onClick={() => {
            setOpen(small);
            setHeld(false);
          }}
        >
          {a.text}
        </button>
        {small && ["waiting", "coming", "cannot"].includes(a.state) && <span className="ask-short">{said || "not done"}</span>}
        {!small && (
          <div className="ask-foot">
            <p role="status">
              {a.say && <span dir="auto">{a.say} </span>}
              {a.later && <span>the rest is on its way. </span>}
              {said && <b>{said}</b>}
            </p>
            {a.back && (
              <button
                onClick={(e) => {
                  if (byKey(e.currentTarget)) (e.currentTarget.nextElementSibling as HTMLElement).focus();
                  undoAsk(a.id);
                }}
              >
                undo
              </button>
            )}
            <button
              className="ask-down"
              aria-label={a.state === "waiting" ? "never mind" : "take this down"}
              title={a.state === "waiting" ? "never mind" : "take this down"}
              onClick={(e) => {
                if (byKey(e.currentTarget)) handOn(e.currentTarget);
                takeDown(a.id);
              }}
            >
              <Icon name="close" size={14} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
});

/** The slip you are writing: it hangs where you pressed before a word is on it. */
const Draft = memo(function Draft({ spot, paper }: { spot: Spot; paper: string }) {
  const words = useStore((s) => s.asking);
  const over = useStore((s) => along(s, spot.x));
  const who = useStore((s) => (s.me ? s.people?.[s.me] : undefined));
  return (
    <div className={`ask draft ${words ? "begun" : ""} ${words.length > LONG ? "long" : ""}`} data-x={spot.x} data-y={spot.y} data-over={over} aria-hidden style={{ ...hang(spot.x, spot.y, over), zIndex: 999, ["--who" as any]: who?.color, ["--words" as any]: inkOf(who?.color ?? "", paper) }}>
      <i className="ask-pin" />
      <div className="ask-paper">
        <span className="ask-words" dir="auto">
          {words || "…"}
        </span>
      </div>
    </div>
  );
});

const Slips = memo(function Slips() {
  const asks = useStore((s) => s.asks);
  const helper = useStore((s) => s.helper !== false || !!s.asking);
  const at = useStore((s) => {
    // (an empty one would only lie over the words of a note that is being written in)
    const spot = s.asking || (s.spot && !s.spot.asked && !s.editing) ? spotNow(s) : null;
    return spot && `${spot.x} ${spot.y}`;
  });
  const t = useNow(60_000);
  const shown = asks.filter((a) => hangs(a, t));
  // (on a phone they all fold up while something is being written: there is no room for more than that)
  const most = useStore((s) => (s.vw >= NARROW ? OPEN : s.asking ? 0 : 1));
  const latest = shown.filter((a) => a.then !== null).sort((p, q) => q.then! - p.then!).slice(0, most);
  const overs = useStore((s) => shown.map((a) => along(s, a.x)).join(" ")).split(" ").map(Number);
  const spot = at?.split(" ").map(Number);

  const skies = useSkies();
  const film = useStore((s) => isCinema(s.doc));
  const { paper, ink, soft } = paperAt(skies?.a.hour ?? 12, skies?.b.hour ?? 12, film);

  const all = useRef<HTMLDivElement>(null);
  const apart = useRef<ReturnType<typeof keepApart>>(null);
  // (all that decides where they hang, and is not seen to by itself: the slips, how near the room is, how much of the
  // screen it has to itself, and how far along it the one is that is being written: that moves its paper over its pin)
  useStore((s) => `${s.view.zoom} ${stageCentre(s).y} ${!!s.asking} ${spot ? along(s, spot[0]!) : ""}`);
  useLayoutEffect(() => {
    apart.current = keepApart(all.current!);
    return () => apart.current?.stop();
  }, []);
  useLayoutEffect(() => apart.current?.place());
  return (
    <div className="asks" ref={all} style={{ ["--slip" as any]: paper, ["--slip-ink" as any]: ink, ["--slip-soft" as any]: soft }}>
      {shown.map((a, i) => (
        <Slip key={a.id} a={a} over={overs[i]!} fresh={a.then === null || latest.includes(a)} queued={a.state === "waiting" && shown.slice(0, i).some((b) => b.by === a.by && b.state === "waiting")} paper={paper} />
      ))}
      {helper && spot && <Draft spot={{ x: spot[0]!, y: spot[1]!, about: null }} paper={paper} />}
    </div>
  );
});

export const Asks = memo(function Asks() {
  const decorating = useStore((s) => s.decorating);
  return decorating ? <Slips /> : null;
});
