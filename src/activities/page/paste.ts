// Writing that comes from somewhere else, or goes there: a web page, a message, another page in the room.
import { Fragment, Slice, type Mark, type Node } from "prosemirror-model";
import { schema, type Kind } from "./text";

interface Line {
  kind: Kind | null;
  done: true | null;
  words: Node[];
}
const PLAIN = { kind: null, done: null };
const { bold, italic } = schema.marks as { bold: Schema; italic: Schema };
type Schema = (typeof schema.marks)[string];

const asSlice = (lines: Line[]) =>
  Slice.maxOpen(Fragment.from(lines.map(({ kind, done, words }) => schema.node("line", { kind, done }, words))));

const BLOCK = /^(P|DIV|H[1-6]|LI|UL|OL|DL|DT|DD|BLOCKQUOTE|PRE|TABLE|TR|SECTION|ARTICLE|HEADER|FOOTER|MAIN|ASIDE|NAV|FIGURE|FIGCAPTION|HR|ADDRESS)$/;
const NOT_WRITING = /^(SCRIPT|STYLE|TEMPLATE|TITLE|HEAD|SVG|NOSCRIPT|IFRAME|OBJECT|SELECT|TEXTAREA)$/i;

/** The writing in a piece of a web page: lines, what kind they are, bold and italic. Nothing else is taken over. */
export function fromPage(root: ParentNode): Slice {
  const lines: Line[] = [];
  let open: Line | null = null;
  const last = () => open?.words.at(-1)?.text ?? "";
  const line = (): Line => {
    if (!open) lines.push((open = { ...PLAIN, words: [] }));
    return open;
  };
  const walk = (parent: ParentNode, marks: readonly Mark[], keepSpaces: boolean) => {
    for (const node of parent.childNodes) {
      if (node.nodeType === 3) {
        for (const [i, part] of (keepSpaces ? node.nodeValue!.split("\n") : [node.nodeValue!]).entries()) {
          if (i) open = null;
          let text = keepSpaces ? part : part.replace(/[ \t\r\n]+/g, " ");
          if (!keepSpaces && (!open || / $/.test(last()) || !last())) text = text.replace(/^ /, "");
          if (text) line().words.push(schema.text(text, marks));
          else if (keepSpaces && i && part === "") line();
        }
        continue;
      }
      if (node.nodeType !== 1) continue;
      const el = node as HTMLElement;
      const tag = el.nodeName.toUpperCase();
      if (NOT_WRITING.test(tag)) continue;
      if (tag === "BR") {
        if (!open) line(); // two in a row: an empty line
        open = null;
        continue;
      }
      const block = BLOCK.test(tag);
      if (block && (tag !== "P" || !el.closest("li") || last())) open = null;
      if (tag === "LI") {
        const box = el.querySelector("input[type=checkbox], [role=checkbox]");
        const done = el.dataset.done === "yes" || box?.hasAttribute("checked") || box?.getAttribute("aria-checked") === "true";
        const tick = !!box || !!el.dataset.done;
        lines.push((open = { kind: tick ? "tick" : "point", done: tick && done ? true : null, words: [] }));
      } else if (/^H[1-6]$/.test(tag)) lines.push((open = { kind: "heading", done: null, words: [] }));
      const { fontWeight, fontStyle, whiteSpace } = el.style;
      let within = marks;
      if (fontWeight === "normal" || fontWeight === "400") within = bold.removeFromSet(within);
      else if (/^(B|STRONG)$/.test(tag) || fontWeight === "bold" || Number(fontWeight) >= 600) within = bold.create().addToSet(within);
      if (/^(I|EM)$/.test(tag) || fontStyle === "italic") within = italic.create().addToSet(within);
      walk(el, within, keepSpaces || tag === "PRE" || /^pre/.test(whiteSpace));
      if (block) {
        if (tag === "P" && !el.childNodes.length) line(); // an empty line between two others
        open = null;
      }
    }
  };
  walk(root, [], false);
  return asSlice(lines);
}

/** Plain words: every line a line, and "- ", "[ ]" and "[x]" as this page itself writes them. */
export function fromPlain(text: string, $context?: { marks(): readonly Mark[] }, plain?: boolean): Slice {
  const marks = $context?.marks() ?? [];
  const rows = text.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n");
  return asSlice(
    rows.map((row) => {
      const [, sign, rest] = (rows.length > 1 && !plain && /^\s*((?:[-*•] )?\[[ xX]?\]|[-*•]) (.*)$/.exec(row)) || [null, "", row];
      const words = rest!.replace(/\t/g, " ");
      const kind = !sign ? null : sign.includes("[") ? "tick" : "point";
      return { kind, done: /x/i.test(sign!) ? true : null, words: words ? [schema.text(words, marks)] : [] } as Line;
    }),
  );
}

/** As plain words, for anywhere else. */
export function toPlain(slice: Slice): string {
  const out: string[] = [];
  slice.content.forEach((line) => {
    const { kind, done } = line.attrs;
    const sign = slice.content.childCount < 2 ? "" : kind === "tick" ? (done ? "[x] " : "[ ] ") : kind === "point" ? "- " : "";
    out.push(sign + line.textContent);
  });
  return out.join("\n");
}
