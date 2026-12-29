// Where the map is, what is pinned to it, and the small sums that go with both. Nothing here touches the screen.
import type { UserId } from "../../shared/doc";

export interface Spot {
  lat: number;
  lng: number;
}
/** What part of the map is in view. It is the same map at the same size for both, so its middle and how close it is say it all. */
export interface View extends Spot {
  zoom: number;
}
export interface Pin extends Spot {
  text: string;
  /** who put it there */
  by: UserId;
}
/** South, west, north, east. */
export type Box = [number, number, number, number];
export interface Place extends Spot {
  name: string;
  /** its name and the country it is in, to tell one Paris from another */
  full: string;
  box: Box;
}

/** Until somebody moves it, the map shows the whole world. It never asks where anybody is. */
export const WORLD: View = { lat: 13, lng: 10, zoom: 1 };
export const CLOSEST = 19;
/** The top and bottom edge of the map: it cannot show the poles themselves. */
export const EDGE = 85.0511;
export const WORDS = 60;

const real = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
export const between = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));

/** The world goes round: 190 degrees east is 170 west. */
export const wrap = (lng: number) => (lng >= -180 && lng < 180 ? lng : ((((lng + 180) % 360) + 360) % 360) - 180);
/** The same place, on whichever turn of the world is nearest to `by`. */
export const nearest = (lng: number, by: number) => lng + 360 * Math.round((by - lng) / 360);

const fine = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places;
/** As it is kept: finer than one dot on a screen at its closest, and no finer. */
export const tidy = (v: View): View => ({ lat: fine(v.lat, 7), lng: fine(wrap(v.lng), 7), zoom: fine(v.zoom, 3) });

export function viewIn(state: Record<string, any>): View {
  const v = state.view;
  if (!v || !real(v.lat) || !real(v.lng) || !real(v.zoom)) return WORLD;
  return { lat: between(v.lat, -EDGE, EDGE), lng: wrap(v.lng), zoom: between(v.zoom, 0, CLOSEST) };
}

// A pin has two keys, both made from its id: "e:" for where it is and who put it there, "u:" for its words. So two people
// pinning at the same moment change different things, and so do one who moves a pin and one who is writing on it.

/** The pin with this id, if there is one. */
export function pinIn(state: Record<string, any>, id: string): Pin | null {
  const [at, text] = [state[`e:${id}`], state[`u:${id}`]];
  if (!at || !real(at.lat) || !real(at.lng)) return null;
  return {
    lat: between(at.lat, -EDGE, EDGE),
    lng: wrap(at.lng),
    text: typeof text === "string" ? text.slice(0, WORDS) : "",
    by: at.by === "b" ? "b" : "a",
  };
}

/** The same the other way round: where a pin is, as it is kept… */
export const spotKept = ({ lat, lng, by }: Pin) => ({ lat: fine(between(lat, -EDGE, EDGE), 7), lng: fine(wrap(lng), 7), by });
/** …and all of it, as the change that puts it on the map. */
export const asKept = (id: string, pin: Pin): Record<string, unknown> => ({ [`e:${id}`]: spotKept(pin), [`u:${id}`]: pin.text || null });

// The map is drawn on a flat square, 256 dots wide when furthest away and twice that at every step closer.
const flat = ({ lat, lng }: Spot) => ({ x: lng / 360 + 0.5, y: 0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI) });
const round = (x: number, y: number): Spot => ({ lat: (Math.atan(Math.exp((0.5 - y) * 2 * Math.PI)) * 360) / Math.PI - 90, lng: (x - 0.5) * 360 });

/** How far apart two places are on the screen, in dots, when the map is this close. */
export function apart(a: Spot, b: Spot, zoom: number): number {
  const [p, q] = [flat(a), flat({ lat: b.lat, lng: nearest(b.lng, a.lng) })];
  return Math.hypot(p.x - q.x, p.y - q.y) * 256 * 2 ** zoom;
}

/** Whether nobody could see the difference. */
export const alike = (a: View, b: View) => Math.abs(a.zoom - b.zoom) < 0.002 && apart(a, b, b.zoom) < 1;

/**
 * Some of the way (0 to 1) from one view to another, the short way round the world. If it also gets closer or further
 * away, the one spot that both views have in the same place stays still, just as it did under the other person's hand.
 */
export function towards(from: View, to: View, part: number): View {
  const zoom = from.zoom + (to.zoom - from.zoom) * part;
  const [a, b] = [flat(from), flat({ lat: to.lat, lng: nearest(to.lng, from.lng) })];
  const change = 2 ** -from.zoom - 2 ** -to.zoom;
  const left = Math.abs(from.zoom - to.zoom) < 1e-6 ? 1 - part : (2 ** -zoom - 2 ** -to.zoom) / change;
  return { ...round(b.x + (a.x - b.x) * left, b.y + (a.y - b.y) * left), zoom };
}

/** The smallest box with all of these in it, also when they lie on both sides of the line where east meets west. */
export function around(spots: Spot[]): Box {
  const lats = spots.map((s) => s.lat);
  const lngs = spots.map((s) => wrap(s.lng)).sort((a, b) => a - b);
  // leave out the widest empty stretch
  let [west, widest] = [lngs[0]!, lngs[0]! + 360 - lngs.at(-1)!];
  for (let i = 1; i < lngs.length; i++) if (lngs[i]! - lngs[i - 1]! > widest) [west, widest] = [lngs[i]!, lngs[i]! - lngs[i - 1]!];
  return [Math.min(...lats), west, Math.max(...lats), west + 360 - widest];
}

/** What the place finder answered, or null if it knows no such place. */
export function placeFrom(found: any): Place | null {
  const [lat, lng] = [Number(found?.lat ?? NaN), Number(found?.lon ?? NaN)];
  if (!real(lat) || !real(lng)) return null;
  const parts = String(found.display_name ?? "").split(", ").filter(Boolean);
  // a house has no name of its own, only a number in a street
  const name = String(found.name || (/^\d/.test(parts[0] ?? "") ? parts.slice(0, 2).join(" ") : parts[0]) || "").slice(0, WORDS);
  // "Colosseum, 1, Piazza del Colosseo, …, Lazio, 00184, Italy" is "Colosseum, Lazio, Italy"
  const wider = parts.slice(1).filter((p) => !/\d/.test(p)).slice(-2);
  let [south, north, west, east] = (Array.isArray(found.boundingbox) ? found.boundingbox : []).map(Number);
  if (![south, north, west, east].every(real)) [south, north, west, east] = [lat - 0.01, lat + 0.01, lng - 0.01, lng + 0.01];
  // A country with islands on both sides of the line where east meets west is said to go all the way round the world.
  if (east! - west! > 300) [west, east] = [lng - (north! - south!) * 0.75, lng + (north! - south!) * 0.75];
  return { lat, lng, name, full: [name, ...wider].join(", "), box: [south!, west!, north!, east!] };
}
