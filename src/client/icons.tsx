import { get, subscribe } from "./store";
import { pic } from "./wall/pic";

// A handful of small line drawings for buttons.
const P: Record<string, string> = {
  mic: "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v4M9 21h6",
  micOff: "M9 9v3a3 3 0 0 0 5 2.2M15 10V6a3 3 0 0 0-5.7-1.3M6 11a6 6 0 0 0 9.3 5M18 11a6 6 0 0 1-.4 2.2M12 17v4M9 21h6M4 4l16 16",
  cam: "M4 7.5h10a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2zM16 11l5.5-3v8L16 13",
  camOff: "M9 7.5h5a2 2 0 0 1 2 2v4M16 16.2a2 2 0 0 1-2 .3H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 1.5-1.9M16 11l5.5-3v8L16 13M3 3l18 18",
  pin: "M9 4h6l-1 6 3 3v2H7v-2l3-3zM12 15v6",
  eye: "M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z",
  box: "M3.5 8.5l8.5-4 8.5 4v8l-8.5 4-8.5-4zM3.5 8.5l8.5 4 8.5-4M12 12.5v8",
  note: "M5 4h14v10l-5 6H5zM14 20v-6h5",
  photo: "M4 5h16v14H4zM4 15l4.5-4.5 4 4 2.5-2.5L20 17M15.5 8.5a1 1 0 1 0 0 2 1 1 0 0 0 0-2z",
  sticker: "M12 3a9 9 0 1 0 9 9c0-.5 0-1-.1-1.4A6 6 0 0 1 13.400 3.100 9 9 0 0 0 12 3zM9 10.500v.01M9.500 15s1 1.200 2.700 1.200",
  play: "M4 5h16v11H4zM10 8.500l4.500 2.500L10 13.500zM8 20h8",
  phone: "M8 3h8a1.500 1.500 0 0 1 1.500 1.500v15A1.500 1.500 0 0 1 16 21H8a1.500 1.500 0 0 1-1.500-1.500v-15A1.500 1.500 0 0 1 8 3zM11 18h2",
  close: "M6 6l12 12M18 6L6 18",
  plus: "M12 5v14M5 12h14",
  back: "M14 6l-6 6 6 6",
  whole: "M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4",
  drawer: "M4 5h16v14H4zM4 12h16M10 8.500h4M10 15.500h4",
  trash: "M5 7h14M10 7V4.500h4V7M7 7l1 12.500h8L17 7M10.500 10.500v6M13.500 10.500v6",
  out: "M12 16V5M8 9l4-4 4 4M5 14v5h14v-5",
  send: "M4 12l16-7-6 16-3-6.500z",
  copy: "M9 9h10v11H9zM5 15V4h10",
  knight: "M7.500 20h10v-2.200c0-1.900-1.300-3-1.300-5.300 0-3.400-2.100-6.400-6-6.900L9.300 3.800l-.900 2.300C6.300 7.300 4.900 9.500 4.400 11.600l1.900 1.400 2.800-1.300c.3 1.900-1.600 3-1.600 6z",
  pencil: "M4 20l1.200-4.500L16 4.700a1.800 1.800 0 0 1 2.600 0l.700.700a1.800 1.800 0 0 1 0 2.600L8.500 18.800zM14 6.700l3.300 3.300",
  map: "M3.500 6.500l5.500-2 6 2 5.500-2v13l-5.500 2-6-2-5.500 2zM9 4.500v13M15 6.500v13",
  page: "M6 3.500h8.500L18 7v13.500H6zM9 9.500h6M9 13h6M9 16.500h3.500",
  film: "M4 5.500h16v13H4zM4 9.500h16M4 14.500h16M8 5.500v4M8 14.500v4M16 5.500v4M16 14.500v4",
  key: "M14.500 9.500a3.500 3.500 0 1 0-3.300 3.500L4 20.200V22h3v-2h2v-2h2l2.200-2.200a3.500 3.500 0 0 0 1.300-6.300zM15.500 8.500v.01",
  seat: "M7 4v9M7 13h9.500M7 13v7M16.500 13v7M7 16.500h9.500",
  pane: "M5 4h14v13H5zM12 4v13M5 10.500h14M3.500 20h17",
  round: "M4 9.500a2 2 0 0 1 2-2h1.500l1.300-2h6.400l1.300 2H18a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM14.900 11.300a3.400 3.400 0 0 0-6.100 1M9.100 14.700a3.400 3.400 0 0 0 6.100-1M15.200 9.700v1.800h-1.800M8.800 16.300v-1.800h1.800",
  turn: "M19 12a7 7 0 1 1-2.500-5.400M19 4v4h-4",
  songBefore: "M18 6v12l-8.500-6zM6.500 6v12",
  songAfter: "M6 6v12l8.500-6zM17.500 6v12",
  pause: "M9 6.500v11M15 6.500v11",
  go: "M8.500 6v12l9.500-6z",
  save: "M12 4v11M7.500 10.500l4.500 4.500 4.500-4.500M4.500 16v4h15v-4",
  undo: "M8.500 5L4.500 9l4 4M4.500 9h9a5.500 5.500 0 0 1 0 11H9",
  minus: "M5 12h14",
  bulb: "M9.500 17.500h5M10 20.500h4M9.500 17.500c0-2.500-3-3.800-3-7.500a5.500 5.500 0 0 1 11 0c0 3.700-3 5-3 7.500",
  grip: "M8 16l8-8M8 16h4.500M8 16v-4.500M16 8h-4.500M16 8v4.500",
};

export function Icon({ name, size = 18 }: { name: keyof typeof P | string; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={P[name] ?? ""} />
    </svg>
  );
}

/** The built-in activities have drawings of their own, here and in the drawer; ones added later bring an emoji. */
const BUILT_IN = new Map([["chess", "knight"], ["draw", "pencil"], ["map", "map"], ["page", "page"], ["video", "film"]]);
export const isBuiltIn = (id: string) => BUILT_IN.has(id);

export function ActivityIcon({ id, emoji, size = 18 }: { id: string; emoji?: string; size?: number }) {
  const name = BUILT_IN.get(id);
  if (name) return <Icon name={name} size={size} />;
  return <span className="emoji-icon" style={{ fontSize: size * 0.95 }}>{emoji ?? "✦"}</span>;
}

// ---------------------------------------------------------------- what lies in the drawer

// Small real things, photographed from above (art/drawer.py). To put another one in, add its picture to
// wall/pictures/drawer/ and its name here.
const LYING = new Set(["note", "photo", "sticker", "watch", "chess", "draw", "map", "page", "window", "sound", "box", "key", "decorate", "records"]);

/** A picture of something in the drawer. A name it does not know leaves its place empty. */
export function Art({ name, size = 48 }: { name: string; size?: number }) {
  if (!LYING.has(name)) return <span className="art" style={{ width: size, height: size }} aria-hidden="true" />;
  return <img className="art" src={pic(`drawer/${name}`)} width={size} height={size} alt="" draggable={false} decoding="sync" />;
}

// fetched quietly once the room itself has been painted, so that the drawer never opens empty
const stop = subscribe(() => {
  if (!get().build || !get().lit) return;
  stop();
  for (const name of LYING) new Image().src = pic(`drawer/${name}`);
});
