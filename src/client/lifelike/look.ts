// What the room's saved colours look like here. The saved room is never changed: a colour that was never touched since
// the poster room is shown as its lifelike counterpart, and one that somebody chose is shown as chosen.
import { DEFAULT_LOOK, type Look } from "../../shared/doc";
import { contrast, readable } from "../sky";

export const LIFELIKE: Look = {
  outside: "#171310",
  ink: "#2a2320",
  inkSoft: "#6d625b",
  accent: "#c8552b",
  surface: "#fbf9f6",
  paper1: "#f7df7c",
  paper2: "#f3b3bf",
  paper3: "#b5dba6",
  paper4: "#a9d0ea",
  radius: 10,
  body: "Bricolage",
  hand: "Caveat",
  paint: "",
  cloth: "",
  wood: "",
};

const cache = new WeakMap<Look, Look>();
export function worn(look: Look): Look {
  let out = cache.get(look);
  if (!out) {
    const w: Record<string, any> = { ...look };
    for (const k of Object.keys(LIFELIKE) as (keyof Look)[]) if (look[k] === DEFAULT_LOOK[k]) w[k] = LIFELIKE[k];
    // the small print has to be readable on whatever colour the panels were given
    if (contrast(w.inkSoft, w.surface) < 4.5) w.inkSoft = readable(w.inkSoft, w.surface, w.ink, 4.6);
    out = w as Look;
    cache.set(look, out);
  }
  return out;
}

/** A colour of the room by its name, as it is worn just now: "paper1". */
export const hueOf = (name: string): string => getComputedStyle(document.querySelector(".room") ?? document.documentElement).getPropertyValue(`--${name}`).trim() || String((LIFELIKE as unknown as Record<string, unknown>)[name] ?? "#f7df7c");
