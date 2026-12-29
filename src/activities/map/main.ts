// The map: one map on the wall that both people move together, with pins to put on it.
// The map itself is Leaflet (leafletjs.com, BSD licence). Its pictures, and finding a place by its name, are OpenStreetMap's.
// @ts-expect-error it comes without types
import L from "leaflet";
// @ts-expect-error a stylesheet has no types
import "leaflet/dist/leaflet.css";
import { joinRoom } from "../kit";
import { alike, apart, around, asKept, between, CLOSEST, EDGE, nearest, pinIn, placeFrom, spotKept, tidy, towards, viewIn, WORDS, WORLD, wrap, type Box, type Pin, type Place, type Spot, type View } from "./places";

const room = await joinRoom();
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/** While something is being moved it is sent this often (ms), so the other sees it move without the room being flooded. */
const PACE = 80;
/** How quickly the map (or a pin) glides after the other person's hand, in ms. */
const GLIDE = 120;
const calm = matchMedia("(prefers-reduced-motion: reduce)");

/** Whom the map asks. OpenStreetMap wants that to be changeable without a new version, so the room's settings can say. */
const servers = {
  tiles: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
  finder: "https://nominatim.openstreetmap.org/search",
  credit: $("from").textContent!,
  ...(await fetch("servers.json").then((r) => (r.ok ? r.json() : {}), () => ({}))),
};
$("from").textContent = servers.credit;
$("find").hidden = servers.finder === "off";

// ---------------------------------------------------------------- the map

const map = L.map("map", {
  center: [WORLD.lat, WORLD.lng],
  zoom: WORLD.zoom,
  minZoom: 1,
  maxZoom: CLOSEST,
  attributionControl: false, // who made the pictures is written under the map, always
  zoomControl: false,
  doubleClickZoom: false, // a tap puts a pin down, so two of them should not do something else as well
  boxZoom: false,
  bounceAtZoomLimits: false,
  maxBoundsViscosity: 1,
});
// It can be turned round and round, but not pulled off the wall at the top or the bottom. (Set here and not above, because
// then Leaflet would also push the map back by itself, and that would look like a move somebody made.)
map.options.maxBounds = L.latLngBounds([-EDGE, -1e7], [EDGE, 1e7]);
(window as any).__map = map; // for the tests, like the room's own __room
const pictures = L.tileLayer(servers.tiles, { maxZoom: CLOSEST, updateWhenZooming: false }).addTo(map);

const here = (): View => {
  const { lat, lng } = map.getCenter();
  return { lat, lng, zoom: map.getZoom() };
};
/** Where the room says the map is. On a map made taller than the world, the world is a little closer. */
const there = () => onWall(viewIn(room.state));
/** The nearest view that shows only map, with no bare wall above or below it. */
function onWall(v: View): View {
  const zoom = Math.max(v.zoom, map.getMinZoom());
  const { lat, lng } = map._limitCenter(L.latLng(v.lat, v.lng), zoom, map.options.maxBounds);
  return { lat, lng, zoom };
}
const fit = () => (map.options.minZoom = Math.max(1, Math.ceil(Math.log2(map.getSize().y / 256))));
fit();

// ---------------------------------------------------------------- moving it together

// There is one view, and it is the room's. Whoever has hold of the map moves it and tells the room; for the other, the map
// glides after it. Nobody's map moves while they have hold of it themselves: it catches up when they let go.

/** The fingers (or the mouse button) on the map right now. */
const down = new Set<number>();
/** The map is being moved by this person, or still rolling on from their hand. */
let mine = false;
/** A wheel or a key is never let go of, so it counts as a hand on the map until a moment after. */
let busyTill = 0;
/** The pin whose label this person is writing on. */
let writing: string | null = null;
/** The map is on its way to where the room says it is: step by step, or in one long flight. */
let gliding = 0;
let flying = false;
/** What Leaflet reports right now is this code moving the map, and not a hand. */
let byRoom = false;

const inHand = () => down.size > 0 || mine || writing !== null || performance.now() < busyTill;

function asRoom(move: () => void) {
  byRoom = true;
  move();
  byRoom = false;
}

/** Take hold of the map. Says whether that stopped it on its way. */
function hold(): boolean {
  if (!gliding && !flying) return false;
  cancelAnimationFrame(gliding);
  gliding = 0;
  if (flying) map._stop();
  flying = false;
  const [at, goal] = [here(), there()];
  if (Math.abs(at.zoom - goal.zoom) > 0.03 || apart(at, goal, goal.zoom) > 4) return true;
  arrive(goal); // it was as good as there
  return false;
}

/** The map is where it was going. */
function arrive(goal: View) {
  asRoom(() => {
    // the way Leaflet ends a zoom of its own, so that it fetches the sharp pictures for where it has come to rest
    map._move(L.latLng(goal.lat, nearest(goal.lng, map.getCenter().lng)), goal.zoom, undefined, true);
    map.fire("zoom").fire("move")._moveEnd(true);
  });
}

/** Bring the map to where the room says it is, unless this person has hold of it. */
function settle() {
  if (inHand() || flying || gliding || alike(here(), there())) return;
  const at = here();
  if (calm.matches || document.hidden) {
    const v = there();
    asRoom(() => map.setView([v.lat, nearest(v.lng, at.lng)], v.zoom, { animate: false }));
    return;
  }
  asRoom(() => map._moveStart(true));
  glide(at, performance.now());
}

function glide(from: View, then: number) {
  gliding = requestAnimationFrame((now) => {
    gliding = 0;
    const goal = there();
    const { x, y } = map.getSize();
    if (Math.abs(goal.zoom - from.zoom) > 2.5 || apart(from, goal, Math.min(from.zoom, goal.zoom)) > 1.5 * Math.max(x, y)) {
      // a long way: up, over and down again, not past everything in between
      flying = true;
      map.flyTo([goal.lat, nearest(goal.lng, from.lng)], goal.zoom, { duration: 1.6 });
      return;
    }
    const at = towards(from, goal, 1 - Math.exp(-(now - then) / GLIDE));
    if (Math.abs(at.zoom - goal.zoom) < 0.01 && apart(at, goal, goal.zoom) < 0.7) return arrive(goal);
    asRoom(() => map._move(L.latLng(at.lat, at.lng), at.zoom, { pinch: true })); // ("pinch": move everything along, also when only the middle changes)
    glide(at, now);
  });
}

let telling: ReturnType<typeof setTimeout> | undefined;
/** Tell the room where the map is now. */
function tell(view: View, live = false) {
  clearTimeout(telling);
  telling = undefined;
  if (!alike(view, there())) room.set({ view: tidy(view) }, { live });
}
/** Move the map for both of them. */
function go(view: View) {
  tell(onWall(view));
  settle();
}
/** Go to where all of this can be seen. */
function goToBox([south, west, north, east]: Box, closest: number) {
  const { center, zoom } = map._getBoundsCenterZoom(L.latLngBounds([south, west], [north, east]), { paddingTopLeft: [36, 72], paddingBottomRight: [72, 24 + $("from").offsetHeight], maxZoom: closest });
  go({ lat: center.lat, lng: center.lng, zoom });
}

map.on("movestart zoomstart", () => {
  if (byRoom || flying) return;
  hold();
  mine = true;
});
map.on("move", () => {
  if (mine) telling ??= setTimeout(() => mine && tell(here(), true), PACE);
});
// a step closer is told as soon as it begins, so both see it at the same time
map.on("zoomanim", (e: any) => mine && tell({ lat: e.center.lat, lng: e.center.lng, zoom: e.zoom }, true));
map.on("moveend", () => {
  if (byRoom) return;
  if (flying) {
    flying = false;
    return settle();
  }
  if (!mine) return;
  mine = false;
  // it comes to rest at a whole step, where the pictures are sharp, and not off the top or bottom
  go({ ...here(), zoom: Math.round(map.getZoom()) });
});
map.on("resize", () => {
  fit();
  settle();
});

/** This tap was for something else: to catch the moving map, or to finish writing. */
let spent = false;
let pressedAt = 0;
/** The label that this tap finished, so that a tap on its own pin does not open it straight away again. */
let finished: string | null = null;
const wall = $("map");
/** This is the second half of a double tap. The first half has just put a pin down and opened its label, which stays open. */
let second = false;
const onCard = (e: Event) => !!(e.target as Element).closest?.(".card");
wall.addEventListener(
  "pointerdown",
  (e) => {
    if (onCard(e)) return;
    second = writing !== null && performance.now() - pressedAt < 400;
    spent = writing !== null;
    if (second) return e.stopImmediatePropagation();
    finished = writing;
    closeCard();
    if (hold()) spent = true;
    down.add(e.pointerId);
    if (down.size > 1) spent = true;
    pressedAt = performance.now();
    say(null);
  },
  true,
);
wall.addEventListener(
  "mousedown",
  (e) => {
    if (!second || onCard(e)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  },
  true,
);
for (const type of ["pointerup", "pointercancel"]) {
  window.addEventListener(
    type,
    (e) => {
      if (down.delete((e as PointerEvent).pointerId)) setTimeout(settle);
    },
    true,
  );
}
for (const type of ["wheel", "keydown"]) {
  wall.addEventListener(
    type,
    (e) => {
      if (type === "keydown" && onCard(e)) return;
      hold();
      busyTill = performance.now() + 250;
      setTimeout(settle, 260);
    },
    { capture: true, passive: true },
  );
}

$("closer").onclick = () => go({ ...there(), zoom: Math.min(CLOSEST, Math.round(there().zoom) + 1) });
$("further").onclick = () => go({ ...there(), zoom: Math.max(map.getMinZoom(), Math.round(there().zoom) - 1) });
$("world").onclick = () => go(WORLD);
$("pins").onclick = () => goToBox(around([...shown.values()].map((s) => s.pin)), 14);

room.sharePointer();

// ---------------------------------------------------------------- pins

interface Shown {
  pin: Pin;
  /** where it is drawn; it glides to where the pin is */
  at: Spot;
  marker: any;
  el: HTMLElement;
  label: HTMLElement;
  card?: { el: HTMLElement; finish: () => void };
}
const shown = new Map<string, Shown>();
/** The pin in this person's hand. */
let held: string | null = null;
let started = false;

// (the clear circle is there so that a finger finds the pin)
const PIN = `<svg viewBox="0 0 24 34" aria-hidden="true"><circle cx="12" cy="13" r="15" fill="transparent"/><path class="needle" d="M12 15v18"/><path class="glint" d="M11.6 17v13"/><circle class="head" cx="12" cy="9" r="7.500"/></svg>`;

const stored = (id: string) => pinIn(room.state, id);
/** Put a pin on the map. (Its name is drawn by lot, and does not give away when it was put there.) */
function pinDown(at: Spot, text = ""): string {
  const id = room.me + Math.random().toString(36).slice(2, 12);
  room.set(asKept(id, { ...at, text, by: room.me }));
  return id;
}
const whose = (pin: Pin) => (pin.by === room.me ? "your pin" : `${room.people[pin.by].name}'s pin`);
const place = (s: Shown) => s.marker.setLatLng([s.at.lat, nearest(s.at.lng, map.getCenter().lng)]);

function add(id: string, pin: Pin): Shown {
  const el = document.createElement("div");
  el.innerHTML = PIN;
  const label = document.createElement("div");
  label.className = "label";
  el.append(label);
  const marker = L.marker([pin.lat, nearest(pin.lng, map.getCenter().lng)], {
    icon: L.divIcon({ className: `pin${started ? " new" : ""}`, html: el, iconSize: [0, 0], iconAnchor: [0, 0] }),
    draggable: true,
    autoPanOnFocus: false,
    riseOnHover: true,
  }).addTo(map);
  const s: Shown = { pin, at: { lat: pin.lat, lng: pin.lng }, marker, el: marker.getElement(), label };
  s.el.style.setProperty("--whose", room.people[pin.by].color);
  s.el.style.setProperty("--tilt", `${((id.charCodeAt(id.length - 1) % 5) - 2) * 0.8}deg`); // no two labels hang quite the same
  let timer: ReturnType<typeof setTimeout> | undefined;
  const put = (live: boolean) => {
    clearTimeout(timer);
    timer = undefined;
    const pin = stored(id);
    // it may have been taken away in the meantime: then it stays away
    if (pin) room.set({ [`e:${id}`]: spotKept({ ...pin, ...s.at }) }, { live });
  };
  marker.on("dragstart", () => {
    held = id;
    s.el.classList.add("held");
  });
  marker.on("drag", () => {
    const { lat, lng } = marker.getLatLng();
    s.at = { lat, lng };
    timer ??= setTimeout(() => held === id && put(true), PACE);
  });
  marker.on("dragend", () => {
    held = null;
    s.el.classList.remove("held");
    put(false);
  });
  marker.on("click", () => finished !== id && openCard(id));
  s.el.addEventListener("keydown", (e) => {
    if (e.target !== s.el || (e.key !== "Enter" && e.key !== " ")) return;
    e.preventDefault();
    e.stopPropagation();
    openCard(id);
  });
  shown.set(id, s);
  return s;
}

function remove(id: string) {
  const s = shown.get(id)!;
  shown.delete(id);
  if (writing === id) writing = null;
  if (held === id) held = null;
  s.marker.remove();
}

function drawPins() {
  for (const id of [...shown.keys()]) if (!stored(id)) remove(id);
  for (const key of Object.keys(room.state)) {
    const id = key.slice(2);
    const pin = key.startsWith("e:") && stored(id);
    if (!pin) continue;
    const s = shown.get(id) ?? add(id, pin);
    s.pin = pin;
    if (held !== id && (s.at.lat !== pin.lat || wrap(s.at.lng) !== pin.lng)) drift();
    if (s.label.textContent !== pin.text) s.label.textContent = pin.text;
    s.label.hidden = !pin.text || !!s.card;
    s.el.setAttribute("aria-label", pin.text ? `${whose(pin)}: ${pin.text}` : whose(pin));
  }
  $("pins").hidden = !shown.size;
  $("how").hidden = !!shown.size;
  if (!inHand()) sides();
  started = true;
  // words written on a pin while the other was taking it away: they go too
  const loose = Object.keys(room.state).filter((key) => key.startsWith("u:") && !stored(key.slice(2)));
  if (loose.length) room.set(Object.fromEntries(loose.map((key) => [key, null])));
}

let drifting = 0;
/** Pins that the other person is moving glide to where they are. */
function drift(then = performance.now()) {
  if (drifting) return;
  drifting = requestAnimationFrame((now) => {
    drifting = 0;
    let more = false;
    for (const [id, s] of shown) {
      if (id === held || (s.at.lat === s.pin.lat && wrap(s.at.lng) === s.pin.lng)) continue;
      const zoom = map.getZoom();
      const next = towards({ ...s.at, zoom }, { ...s.pin, zoom }, calm.matches ? 1 : 1 - Math.exp(-(now - then) / GLIDE));
      const arrived = apart(next, s.pin, zoom) < 0.5;
      s.at = arrived ? { lat: s.pin.lat, lng: s.pin.lng } : { lat: next.lat, lng: next.lng };
      more ||= !arrived;
      place(s);
    }
    if (more) drift(now);
    else sides();
  });
}

/** Labels hang beside their pins, on the side where there is room, and a card is always whole: never off the edge or under the buttons. */
function sides() {
  const { x: edge, y: height } = map.getSize();
  const [buttons, from, find] = ["steps", "from", "find"].map((id) => $(id).getBoundingClientRect());
  let covered = false;
  for (const s of shown.values()) {
    const { x, y } = map.latLngToContainerPoint(s.marker.getLatLng());
    if (!s.card) {
      const w = s.label.offsetWidth + 20;
      s.el.classList.toggle("left", x + w > edge && x - w > 0);
      continue;
    }
    const { el } = s.card;
    const [w, h] = [el.offsetWidth, el.offsetHeight];
    const em = parseFloat(getComputedStyle(s.el).fontSize);
    const bottom = height - from!.height - 6;
    const right = Math.min(edge, y + 0.6 * em + h > buttons!.top ? buttons!.left : edge) - 6;
    let left = x + 0.85 * em;
    let top = between(y - 2.2 * em, 6, bottom - h);
    if (left + w > right) left = x - 0.85 * em - w;
    if (left < 6) {
      // no room on either side: under the point of the pin, or over its head
      left = between(x - w / 2, 6, right - w);
      top = y + 0.5 * em + h < bottom ? y + 0.5 * em : y - 2.5 * em - h;
    }
    Object.assign(el.style, { left: `${left - x}px`, top: `${top - y}px` });
    covered = top < find!.bottom && left < find!.right;
  }
  // while somebody writes just where the box for places is, the box makes way
  $("find").classList.toggle("away", covered);
}
// the world goes round and the pins are on it once: always on the turn that is in view
map.on("move", () => {
  const { lng } = map.getCenter();
  for (const s of shown.values()) if (Math.abs(s.marker.getLatLng().lng - lng) > 180) place(s);
});
map.on("moveend", sides);

map.on("click", (e: any) => {
  // a long press is somebody holding the map still, not a tap
  if (spent || e.originalEvent.detail > 1 || performance.now() - pressedAt > 500) return;
  openCard(pinDown(e.latlng));
});

/** The label becomes a card to write on. */
function openCard(id: string) {
  if (writing === id) return;
  closeCard();
  const s = shown.get(id);
  if (!s) return;
  hold();
  writing = id;
  const el = document.createElement("div");
  el.className = "card";
  const input = document.createElement("input");
  Object.assign(input, { type: "text", value: s.pin.text, maxLength: WORDS, placeholder: "a few words", autocomplete: "off", enterKeyHint: "done" });
  input.setAttribute("aria-label", "what this pin says");
  const line = document.createElement("p");
  const who = document.createElement("span");
  who.textContent = s.pin.by === room.me ? "you put this here" : `${room.people[s.pin.by].name} put this here`;
  const away = document.createElement("button");
  away.className = "plain";
  away.textContent = "take away";
  line.append(who, away);
  el.append(input, line);
  s.el.append(el);
  s.label.hidden = true;
  s.marker.setZIndexOffset(10000);
  // what happens on the card is not for the map underneath
  L.DomEvent.disableClickPropagation(el);

  let timer: ReturnType<typeof setTimeout> | undefined;
  const write = (live: boolean) => {
    clearTimeout(timer);
    timer = undefined;
    const text = input.value.trim();
    const pin = stored(id);
    if (pin && text !== pin.text) room.set({ [`u:${id}`]: text || null }, { live });
  };
  let wrote = false;
  s.card = { el, finish: () => wrote && write(false) };
  input.addEventListener("input", () => {
    wrote = true;
    timer ??= setTimeout(() => write(true), PACE);
  });
  input.addEventListener("keydown", (e) => {
    if ((e.key === "Enter" && !e.isComposing) || e.key === "Escape") closeCard();
  });
  // looking away from it is finishing it, but pressing the button beside it is not looking away
  el.addEventListener("focusout", (e) => !el.contains(e.relatedTarget as Node | null) && closeCard());
  el.addEventListener("mousedown", (e) => e.target !== input && e.preventDefault());
  away.onclick = () => takeAway(id);
  sides();
  input.focus({ preventScroll: true });
}

function closeCard() {
  if (writing === null) return;
  const s = shown.get(writing);
  writing = null;
  if (!s?.card) return;
  const { el, finish } = s.card;
  s.card = undefined;
  finish();
  el.remove();
  s.label.hidden = !s.pin.text;
  s.marker.setZIndexOffset(0);
  sides();
  setTimeout(settle);
}

function takeAway(id: string) {
  const pin = stored(id);
  closeCard();
  room.set({ [`e:${id}`]: null, [`u:${id}`]: null });
  if (pin) say(pin.text ? `“${pin.text}” is taken away.` : "The pin is taken away.", { text: "put it back", press: () => room.set(asKept(id, pin)) });
}

// ---------------------------------------------------------------- going to a place by its name

const where = $<HTMLInputElement>("where");
const said = $("said");

function say(text: string | null, then?: { text: string; press: () => void }) {
  said.hidden = !text;
  said.textContent = text ?? "";
  if (!text || !then) return;
  const button = document.createElement("button");
  button.className = "plain";
  button.textContent = then.text;
  button.onclick = () => {
    say(null);
    then.press();
  };
  said.append(button);
}

// OpenStreetMap's place finder is free and shared by everyone. It is asked only when somebody presses return, never while
// they write; one question at a time, at most one a second, and never the same one twice.
let asking = false;
let next: string | null = null;
let askedAt = -Infinity;
const known = new Map<string, Place | null>();

async function lookUp(name: string): Promise<Place | null> {
  if (known.has(name)) return known.get(name)!;
  await new Promise((r) => setTimeout(r, askedAt + 1050 - performance.now()));
  askedAt = performance.now();
  const url = new URL(servers.finder); // (some want a key in their address, and it stays in there)
  for (const [k, v] of Object.entries({ q: name, format: "jsonv2", limit: "1", "accept-language": navigator.language })) url.searchParams.set(k, v);
  const answer = await fetch(url, { signal: AbortSignal.timeout(12_000) });
  if (!answer.ok) throw new Error(String(answer.status));
  const place = placeFrom((await answer.json())[0]);
  known.set(name, place);
  return place;
}

async function find(name: string) {
  next = name;
  if (asking) return; // it is asked when this one has been answered
  asking = true;
  while (next) {
    const now: string = next;
    next = null;
    say(servers.finder.includes("//nominatim.openstreetmap.org/") ? "Asking OpenStreetMap…" : "Asking the place finder…");
    let place: Place | null;
    try {
      place = await lookUp(now);
    } catch {
      if (!next) say("The place finder can't be reached just now.");
      continue;
    }
    if (next) continue;
    if (!place) {
      say(`Nothing found for “${now}”.`);
      continue;
    }
    const { lat, lng, name: called, full, box } = place;
    say(full, { text: "put a pin there", press: () => pinDown({ lat, lng }, called) });
    goToBox(box, 17);
  }
  asking = false;
}

where.addEventListener("keydown", (e) => {
  if (e.key === "Escape") return where.blur();
  // return can also mean "yes, that word" to someone writing in Chinese or Japanese
  if (e.key !== "Enter" || e.isComposing) return;
  const name = where.value.trim().replace(/\s+/g, " ");
  if (!name) return;
  where.blur();
  void find(name);
});

// ---------------------------------------------------------------- keeping up with the room

// Pictures that can't be fetched leave the sea showing through: say so, and try again only when there is a line again.
let missing = false;
pictures.on("loading", () => (missing = false));
pictures.on("tileerror", () => ((missing = true), ($("missing").hidden = false)));
pictures.on("load", () => ($("missing").hidden = !missing));
window.addEventListener("online", () => pictures.redraw());
room.onRefused(() => say("There is no more space on this map. Take a pin away first."));
room.onChange(() => {
  settle();
  drawPins();
});
