// What is made of paper: the notes and the photos, and what holds them to the wall.
import { memo, useLayoutEffect, useRef, useState } from "react";
import type { Obj } from "../../shared/doc";
import { clearDraft, erase, flush, get, isDraft, set, useStore } from "../store";
import { writeIn, type Pen } from "../writing";
import { hang, outline, type Hang } from "./sheet";

function noteSize(o: Obj): number {
  const len = Math.max(14, (o.props.text as string).length);
  const lines = (o.props.text as string).split("\n").length;
  const area = (o.w - 36) * (o.h - 36);
  return Math.round(Math.max(17, Math.min(46, Math.sqrt(area / (len * 0.62 + lines * 6)))));
}

/** What paper.css needs to know of how a sheet hangs. (Few boxes, and few of these: the whole wall is worked out again
    each time the eye moves.) */
function paperVars(obj: Obj, how: Hang): any {
  return { "--f": how.f.toFixed(3), "--h": `${obj.h}px`, "--flip": how.flip ? -1 : 1 };
}

export const Note = memo(function Note({ obj }: { obj: Obj }) {
  const editing = useStore((s) => s.editing === obj.id);
  const done = () => {
    flush();
    const s = get();
    const cur = s.doc?.objects[obj.id];
    if (s.editing === obj.id) set({ editing: null });
    // Only discard newly created blank drafts; existing notes keep the box-and-erase safeguard.
    if (cur && isDraft(obj.id)) {
      clearDraft(obj.id);
      if (!cur.props.text.trim() && cur.by === s.me) {
        erase(obj.id);
        if (get().selected === obj.id) set({ selected: null });
      }
    }
  };
  const how = hang(obj);
  const tilt = `rotate(${how.tilt.toFixed(2)}deg)`; // nobody writes quite level
  return (
    <div className={`sheet cast-${how.shape}`} style={paperVars(obj, how)}>
      <div className={`note paper${obj.props.paper} bend-${how.shape}`} style={{ fontSize: noteSize(obj), clipPath: `path("${outline(obj)}")` }}>
        {how.crease && <i className={`crease ${how.crease}`} style={{ backgroundPositionX: how.worn }} />}
        {editing ? (
          <Writing id={obj.id} text={obj.props.text} tilt={tilt} done={done} />
        ) : (
          <div className="note-text" style={{ transform: tilt }}>
            {obj.props.text}
          </div>
        )}
      </div>
      <i className="tape tack" style={{ marginLeft: how.at }} />
    </div>
  );
});

/** The note while you write in it. The words are not tied to the box by React, which would throw the cursor to the end. */
function Writing({ id, text, tilt, done }: { id: string; text: string; tilt: string; done: () => void }) {
  const area = useRef<HTMLTextAreaElement>(null);
  const pen = useRef<Pen | null>(null);
  const [first] = useState(text);
  useLayoutEffect(() => {
    const el = area.current!;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
    pen.current = writeIn(id, el); // from here on it looks after the words in the box
    // the browser's own undo knows nothing of the other person's words, and mixes them up
    const own = (e: InputEvent) => {
      if (e.inputType !== "historyUndo" && e.inputType !== "historyRedo") return;
      e.preventDefault();
      e.inputType === "historyUndo" ? pen.current?.undo() : pen.current?.redo();
    };
    el.addEventListener("beforeinput", own);
    return () => {
      el.removeEventListener("beforeinput", own);
      pen.current?.stop();
    };
  }, [id]);
  return (
    <textarea
      ref={area}
      data-nodrag
      style={{ transform: tilt }}
      defaultValue={first}
      placeholder="write something…"
      onInput={(e) => {
        if (e.currentTarget.value.trim()) clearDraft(id);
        pen.current?.typed();
      }}
      onCompositionStart={() => pen.current?.compose(true)}
      onCompositionEnd={() => pen.current?.compose(false)}
      onBlur={done}
      onKeyDown={(e) => {
        const key = e.key.toLowerCase();
        if (e.key === "Escape") e.currentTarget.blur();
        else if ((e.metaKey || e.ctrlKey) && !e.altKey && (key === "z" || (key === "y" && e.ctrlKey))) {
          e.preventDefault();
          key === "y" || e.shiftKey ? pen.current?.redo() : pen.current?.undo();
        }
        e.stopPropagation();
      }}
    />
  );
}

export const Photo = memo(function Photo({ obj }: { obj: Obj }) {
  const how = hang(obj);
  return (
    <div className={`sheet cast-${how.shape}`} style={paperVars(obj, how)}>
      <div className="photo bend-print" style={{ clipPath: `path("${outline(obj)}")` }}>
        <img src={`/assets/${obj.props.asset}`} alt="" draggable={false} decoding="async" />
        <i className="sheen" />
      </div>
      <i className={`tape ${how.by === "tape" ? `strip strip-${how.tape}` : "tack"}`} style={{ marginLeft: how.at }} />
    </div>
  );
});
