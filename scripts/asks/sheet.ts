// Plain drawings of what each ask did to the room, all on one page, to look over in a minute.
import type { Doc, Obj } from "../../src/shared/doc";
import { isPiece } from "../../src/shared/pieces";
import type { Tried } from "../try-asks";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const WHO = { a: "#ff4d8d", b: "#2d7ff9" } as const;
const PAPER = ["", "#f7df7c", "#f3b3bf", "#b5dba6", "#a9d0ea"];

function draw(o: Obj, was: Obj | undefined): string {
  const changed = o !== was;
  const edge = changed ? `stroke="#e00" stroke-width="5"` : `stroke="#0006" stroke-width="2"`;
  let fill = "#ddd";
  let label = o.id;
  if (isPiece(o)) {
    const k = o.props.kind;
    label = k;
    fill = o.props.colour ?? (o.props.who ? WHO[o.props.who] : k === "plant" ? "#4f8a4c" : k === "lamp" ? (o.props.lit ? "#ffd27a" : "#999") : "#5a4a40");
  } else if (o.type === "note") [fill, label] = [PAPER[o.props.paper]!, String(o.props.text)];
  else if (o.type === "photo") fill = "#cbd3da";
  else if (o.type === "tile") [fill, label] = ["#9cc4e8", `window ${o.props.user}`];
  else if (o.type === "sticker") [fill, label] = ["#fff8", o.props.kind];
  else if (o.type === "activity") [fill, label] = ["#fff", o.props.activity];
  const [cx, cy] = [o.x + o.w / 2, o.y + o.h / 2];
  return `<g transform="rotate(${o.rot} ${cx} ${cy})"><rect x="${o.x}" y="${o.y}" width="${o.w}" height="${o.h}" fill="${fill}" ${edge}/><text x="${cx}" y="${cy}" font-size="26" text-anchor="middle">${esc(label.slice(0, 26))}</text></g>`;
}

function picture(t: Tried): string {
  const d: Doc = t.after;
  const layer = (o: Obj) => (!isPiece(o) ? 1 : o.props.on === "table" ? 2 : 0);
  const list = Object.values(d.objects)
    .filter((o) => !o.boxed)
    .sort((a, b) => layer(a) - layer(b) || (isPiece(a) && isPiece(b) ? a.props.v - b.props.v : a.z - b.z));
  const paint = d.look.paint || "#e9dfd0";
  return `<svg viewBox="0 0 1600 1000"><rect width="1600" height="800" fill="${paint}"/><rect x="60" y="655" width="1480" height="145" fill="${d.look.cloth || "#a9ad8c"}"/>
${list.filter((o) => layer(o) === 0).map((o) => draw(o, t.before.objects[o.id])).join("")}<rect y="800" width="1600" height="200" fill="${d.look.wood || "#c99a62"}"/>
${list.filter((o) => layer(o) > 0).map((o) => draw(o, t.before.objects[o.id])).join("")}
<circle cx="${t.spot.x}" cy="${t.spot.y}" r="14" fill="none" stroke="#000" stroke-width="6"/></svg>`;
}

export const sheet = (list: Tried[]) => `<!doctype html><meta charset="utf-8"><style>body{margin:12px;font:13px/1.35 system-ui;display:grid;grid-template-columns:repeat(4,1fr);gap:14px}
svg{width:100%;display:block;font-family:system-ui}b{display:block}.bad b{color:#c00}i{color:#555}</style>
${list.map((t) => `<div class="${t.good ? "" : "bad"}">${picture(t)}<b>${esc(t.ask.words)}</b>${t.trouble ?? t.state}${t.say ? ` <i>“${esc(t.say)}”</i>` : ""}${t.later ? ` → ${esc(t.later)}` : ""}</div>`).join("\n")}`;
