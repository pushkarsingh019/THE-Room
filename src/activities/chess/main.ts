// Chess, as it appears in the room.
import { joinRoom } from "../kit";
import { lastMoveOf, mayMove, mayTakeBack, newGame, normal, play, replay, seatOf, status, takeBack, targets, whoIsWhere, type ChessState } from "./game";
import { NAMES, onHead, piece } from "./pieces";

const room = await joinRoom<ChessState>();
const $ = (id: string) => document.getElementById(id)!;
const board = $("board");
const me = room.me;
const name = (u: "a" | "b" | null) => (u ? (u === me ? "you" : room.people[u].name) : "");

let picked: string | null = null;
let promoting: { from: string; to: string } | null = null;
/** where the keyboard was when it was asked what the pawn becomes */
let asked = "";
let confirmNew = false;
let confirmTimer: ReturnType<typeof setTimeout> | undefined;

// Build the 64 square buttons once and patch classes/pieces in place, preserving focus and avoiding DOM churn.
const cells: { el: HTMLButtonElement; pieceKey: string; type?: string }[] = [];
const FILES = "abcdefgh";
{
  const frag = document.createDocumentFragment();
  for (let i = 0; i < 64; i++) {
    const btn = document.createElement("button");
    frag.append(btn);
    cells.push({ el: btn, pieceKey: "" });
  }
  board.append(frag);
  $("letters").innerHTML = "<i></i>".repeat(16);
}
const still = matchMedia("(prefers-reduced-motion: reduce)");
/** Where each piece stood when the board was last drawn, from which side it was seen, and which one was in the hand. */
let stood = new Map<string, number>();
let seen: { flipped: boolean; held: string | undefined } | null = null;

const expectedGuard = () => ({
  rev: (typeof room.state.rev === "number" ? room.state.rev : null) as any,
  mid: (typeof room.state.mid === "string" && room.state.mid.length > 0 ? room.state.mid : null) as any,
});

function move(from: string, to: string, promotion?: string) {
  const state = normal(room.state);
  const patch = play(state, me, from, to, promotion);
  picked = null;
  promoting = null;
  if (patch) room.set(patch, { expected: expectedGuard() });
  else draw();
}

/** The squares a tap may mean, the likelier first: the piece whose head is under the finger, then the square behind it. */
function under(e: MouseEvent): string[] {
  const at = cells.findIndex((c) => c.el.contains(e.target as Node));
  if (at < 0) return [];
  const { el } = cells[at]!;
  const front = cells[at + 8];
  const r = el.getBoundingClientRect();
  // (pressed from the keyboard, it is the square itself)
  const head = e.detail > 0 && front && onHead(front.type, (e.clientX - r.left) / r.width - 0.5, (r.bottom - e.clientY) / r.height);
  return (head ? [front.el, el] : [el]).map((b) => b.dataset.sq!);
}

function tap(squares: string[]) {
  const state = normal(room.state);
  const game = replay(state.moves);
  if (!mayMove(state, me, game)) return;
  const reach = picked ? targets(state, picked, game).map((t) => t.to) : [];
  const square = squares.find((sq) => reach.includes(sq) || game.get(sq as any)?.color === game.turn()) ?? squares.at(-1);
  if (!square) return;
  if (picked) {
    const t = targets(state, picked, game).find((x) => x.to === square);
    if (t) {
      if (t.promotion) {
        promoting = { from: picked, to: square };
        asked = square;
        return draw();
      }
      return move(picked, square);
    }
  }
  const on = game.get(square as any);
  picked = on && on.color === game.turn() && square !== picked ? square : null;
  draw();
}

function draw() {
  const state = normal(room.state);
  const game = replay(state.moves);
  const st = status(state, game);
  const mySeat = seatOf(state, me);
  const flipped = mySeat === "b";
  const myTurn = mayMove(state, me, game);
  const last = lastMoveOf(state.moves);
  const reachSet = new Set(picked ? targets(state, picked, game).map((t) => t.to) : []);
  const inCheck = game.isCheck();
  const turn = game.turn();
  const who = whoIsWhere(state.moves);
  const stands = new Map<string, number>();
  const before = seen;
  const slide = !!before && before.flipped === flipped && !still.matches && !document.hidden;

  let idx = 0;
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const f = flipped ? 7 - col : col;
      const r = flipped ? row + 1 : 8 - row;
      const sq = `${FILES[f]}${r}`;
      const p = game.get(sq as any);
      const dark = (f + r) % 2 === 1;
      const cls = [
        "sq",
        dark ? "dark" : "light",
        picked === sq ? "picked" : "",
        last && (last.from === sq || last.to === sq) ? "last" : "",
        reachSet.has(sq) ? (p ? "take" : "go") : "",
        p && p.type === "k" && p.color === turn && inCheck ? "check" : "",
        myTurn && p && p.color === turn ? "own" : "",
      ]
        .filter(Boolean)
        .join(" ");
      const label = `${sq}${p ? `, ${p.color === "w" ? "white" : "black"} ${NAMES[p.type]}` : ""}`;
      const at = idx++;
      const cell = cells[at]!;
      const btn = cell.el;
      if (btn.dataset.sq !== sq) btn.dataset.sq = sq;
      if (btn.className !== cls) btn.className = cls;
      if (btn.getAttribute("aria-label") !== label) btn.setAttribute("aria-label", label);
      const id = p ? (who.get(sq) ?? sq) : "";
      if (p) stands.set(id, at);
      const pk = p ? `${p.color}${p.type}${id}${sq}` : "";
      if (cell.pieceKey !== pk) {
        const taken = slide && p && cell.type ? btn.querySelector(".piece") : null;
        cell.pieceKey = pk;
        cell.type = p?.type;
        btn.innerHTML = p ? piece(p.type, p.color, id, sq) : "";
        if (taken) leave(btn, taken);
        if (slide) arrive(btn, stood.get(id), at, id === before!.held);
      }
    }
  }
  stood = stands;
  seen = { flipped, held: picked ? who.get(picked) : undefined };
  [...$("letters").children].forEach((el, i) => {
    const n = i % 8;
    (el as HTMLElement).style.setProperty("--n", String(n));
    (el as HTMLElement).style.setProperty("--at", String(i < 8 ? (flipped ? 7 - n : n) : 8 + (flipped ? n : 7 - n)));
  });
  board.classList.toggle("mine", myTurn);

  let text = "";
  if (st.kind === "checkmate") text = st.winner ? (st.winner === me ? "checkmate. you won!" : `checkmate. ${name(st.winner)} won`) : "checkmate";
  else if (st.kind === "stalemate") text = "stalemate. nobody wins";
  else if (st.kind === "draw") text = "a draw";
  else if (st.kind === "fresh") text = state.white ? `${name(state.white)} ${state.white === me ? "play" : "plays"} white. ${state.white === me ? "your move" : "their move"}` : "whoever moves first plays white";
  else text = `${st.turn === me ? "your move" : `${name(st.turn)}'s move`}${st.kind === "check" ? " · check" : ""}`;
  $("status").textContent = text;
  $("status").classList.toggle("mine", myTurn);

  const back = $("back") as HTMLButtonElement;
  back.hidden = !mayTakeBack(state, me) || st.over;
  const again = $("new") as HTMLButtonElement;
  again.hidden = !state.moves.length;
  again.textContent = confirmNew ? "start over?" : st.over ? "play again" : "new game";
  again.classList.toggle("solid", st.over || confirmNew);
  $("count").textContent = state.past.length ? `${state.past.length} game${state.past.length === 1 ? "" : "s"} played` : "";

  const promo = $("promo");
  const held = promo.contains(document.activeElement);
  promo.hidden = !promoting;
  if (promoting) {
    promo.innerHTML = ["q", "r", "b", "n"].map((t) => `<button data-promo="${t}" aria-label="${NAMES[t]}">${piece(t, turn, "d1", t)}</button>`).join("");
    promo.querySelector("button")!.focus();
  } else if (held) cells.find((c) => c.el.dataset.sq === asked)?.el.focus();
}

/** A piece goes to its square by hand: a little off the board, across, and down. One that was not on the board is put there. */
function arrive(square: HTMLElement, from: number | undefined, to: number, held: boolean) {
  const el = square.querySelector<HTMLElement>(".piece");
  if (!el) return;
  if (from === undefined) return void el.animate([{ opacity: 0 }, { opacity: 1 }], 260);
  const x = ((from % 8) - (to % 8)) * square.offsetWidth;
  const y = (Math.floor(from / 8) - Math.floor(to / 8)) * square.offsetHeight;
  if (!x && !y) return;
  const timing = { duration: 260 + Math.min(260, Math.hypot(x, y) * 1.1), easing: "cubic-bezier(0.45, 0.05, 0.25, 1)" };
  const [up, off] = [{ transform: "translateY(-9%)" }, { transform: "translate(3%, 7%)", opacity: 0.7 }];
  el.querySelector(".body")!.animate([held ? up : { transform: "none" }, { ...up, offset: 0.2 }, { ...up, offset: 0.72 }, { transform: "none" }], timing);
  el.querySelector(".shade")!.animate([held ? off : { transform: "none" }, { ...off, offset: 0.2 }, { ...off, offset: 0.72 }, { transform: "none" }], timing);
  el.classList.add("moving");
  el.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: "none" }], timing).onfinish = () => el.classList.remove("moving");
}

/** What has been taken stays until the piece that takes it is there. */
function leave(square: HTMLElement, el: Element) {
  el.classList.replace("piece", "taken");
  square.append(el);
  el.animate([{ opacity: 1 }, { opacity: 1, offset: 0.6 }, { opacity: 0 }], 460).onfinish = () => el.remove();
}

board.addEventListener("click", (e) => tap(under(e)));
// from the keyboard, the arrows go from square to square
board.addEventListener("keydown", (e) => {
  const at = cells.findIndex((c) => c.el === e.target);
  const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -8, ArrowDown: 8 }[e.key];
  if (at < 0 || !step) return;
  e.preventDefault();
  const to = at + step;
  if (Math.abs(step) === 8 || Math.floor(to / 8) === Math.floor(at / 8)) cells[to]?.el.focus();
});
$("promo").addEventListener("click", (e) => {
  const t = (e.target as HTMLElement).closest<HTMLElement>("[data-promo]")?.dataset.promo;
  if (t && promoting) return move(promoting.from, promoting.to, t);
  putBack();
});
/** Tapped by mistake, or thought better of it: the pawn stays where it was. */
function putBack() {
  if (!promoting) return;
  promoting = null;
  picked = null;
  draw();
}
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") putBack();
});
$("back").addEventListener("click", () => {
  const state = normal(room.state);
  const patch = takeBack(state, me);
  if (patch) room.set(patch, { expected: expectedGuard() });
});
$("new").addEventListener("click", () => {
  const state = normal(room.state);
  if (!status(state).over && !confirmNew) {
    confirmNew = true;
    draw();
    clearTimeout(confirmTimer);
    confirmTimer = setTimeout(() => {
      confirmNew = false;
      draw();
    }, 3000);
    return;
  }
  clearTimeout(confirmTimer);
  confirmNew = false;
  room.set(newGame(state, room.now()), { expected: expectedGuard() });
});

room.onChange(() => {
  picked = null;
  promoting = null;
  confirmNew = false;
  clearTimeout(confirmTimer);
  draw();
});
