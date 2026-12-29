// The string of lamps along the top of the wall: one for every day the two of them were here together, hung for good.
// Where everything hangs is worked out in hang.ts; the cable, the shadows and the bloom are drawn in cable.ts; the lamps
// are photographs (art/lamps.py), each three times: as it is by day, lit, and turned low for a film. How much of which is seen
// is up to garland.css.
import { memo, useEffect, useRef, useState, type CSSProperties } from "react";
import { useStore } from "../store";
import { AREA, drawGlow, drawShadow, drawString, GLOW } from "./cable";
import { hang, type Hung, type Lamp } from "./hang";
import { pic } from "./pic";

const dayLabelCache = new Map<string, string>();
const sayDay = (day: string) => {
  let label = dayLabelCache.get(day);
  if (!label) {
    const [y, m, d] = day.split("-").map(Number) as [number, number, number];
    label = new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    dayLabelCache.set(day, label);
  }
  return label;
};

/** For the painter: where along the wall the lamps shine. */
export const lampsAt = (days: string[]) => hang(days).lamps.map((l) => l.x);

/** How finely the string has to be drawn to be sharp on this screen, in a few steps, so that zooming seldom draws it again. */
const fine = (zoom: number) => [1.5, 2, 3, 4.5].find((s) => zoom * (devicePixelRatio || 1) <= s) ?? 6;

const pictures = new Map<string, Promise<HTMLImageElement>>();
function picture(name: string): Promise<HTMLImageElement> {
  let p = pictures.get(name);
  if (!p) {
    const i = new Image();
    i.src = pic(name);
    p = i.decode().then(() => i);
    pictures.set(name, p);
  }
  return p;
}

const box = (y: number): CSSProperties => ({ left: AREA.x, top: y, width: AREA.w });

const Cable = memo(function Cable({ hung }: { hung: Hung }) {
  const per = useStore((s) => fine(s.view.zoom));
  const canvas = useRef<HTMLCanvasElement>(null);
  const shadow = useRef<HTMLCanvasElement>(null);
  const drawn = useRef<Hung | null>(null);
  useEffect(() => {
    let gone = false;
    const draw = async () => {
      const [piece, hook] = await Promise.all([picture("lamps/cable"), picture("lamps/hook")]);
      if (gone || !canvas.current) return;
      drawString(canvas.current, hung, per, piece, hook);
      drawn.current = hung;
    };
    // while somebody is still zooming, the one that is there will do
    let t = setTimeout(go, drawn.current === hung ? 180 : 0);
    function go() {
      draw().catch(() => {
        // the line was gone for a moment
        pictures.clear();
        if (!gone) t = setTimeout(go, 4000);
      });
    }
    return () => {
      gone = true;
      clearTimeout(t);
    };
  }, [hung, per]);
  useEffect(() => drawShadow(shadow.current!, hung), [hung]);
  return (
    <>
      <canvas ref={shadow} className="string-shadow" style={box(AREA.y)} />
      <canvas ref={canvas} className="string" style={box(AREA.y)} />
    </>
  );
});

/** The bloom. When a lamp is added the new light comes up over the old. */
const Bloom = memo(function Bloom({ hung }: { hung: Hung }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => drawGlow(canvas.current!, hung), [hung]);
  return <canvas ref={canvas} className="lamp-glow" style={{ left: 0, top: GLOW.top, width: 1600 }} />;
});

const place = (l: Lamp, fresh: number | null): CSSProperties => ({
  transform: `translate(${l.x.toFixed(2)}px, ${(l.y + l.lead).toFixed(2)}px) rotate(${l.turn.toFixed(2)}deg) scale(${l.size.toFixed(3)})`,
  ["--kind" as any]: l.kind,
  ...(fresh !== null && l.i >= fresh ? { ["--i"]: l.i - fresh } : {}),
});

export const Garland = memo(function Garland({ days }: { days: string[] }) {
  // which lamps were hung while this device was watching: those come on with a little ceremony
  const [seen, setSeen] = useState(days.length);
  const [fresh, setFresh] = useState<number | null>(null);
  if (days.length !== seen) {
    setSeen(days.length);
    setFresh(days.length > seen ? seen : null);
  }
  useEffect(() => {
    if (fresh === null) return;
    const t = setTimeout(() => setFresh(null), 6000);
    return () => clearTimeout(t);
  }, [fresh]);

  if (!days.length) return null;
  const hung = hang(days);
  const added = (l: Lamp) => (fresh !== null && l.i >= fresh ? " lamp-new" : "");
  return (
    <div className={`garland${fresh === 0 ? " first" : ""}${fresh !== null ? " hanging" : ""}`}>
      <Bloom hung={hung} />
      <Cable hung={hung} />
      <div className="lamps lamps-plain">
        {hung.lamps.map((l) => (
          <span key={l.day} className={`lamp${added(l)}`} title={sayDay(l.day)} style={place(l, fresh)}>
            <i />
          </span>
        ))}
      </div>
      {["lit", "low"].map((how) => (
        <div key={how} className={`lamps lamps-${how}`} aria-hidden>
          {hung.lamps.map((l) => (
            <span key={l.day} className={`light${added(l)}`} style={place(l, fresh)}>
              <i />
            </span>
          ))}
        </div>
      ))}
    </div>
  );
});
