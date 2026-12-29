// Where you ask for something in words while decorating ("a lamp here", "make this smaller"). It sits in the tray.
// Pressing somewhere in the room and typing is the whole of it: what you type lands here by itself (see App.tsx).
import { memo, useEffect, useId, useState } from "react";
import { ASK_WORDS } from "../../shared/asks";
import { Icon } from "../icons";
import { get, select, set, useStore } from "../store";
import { AskKey, goOn, isMine, TakeOut, whyNobody, WhoseKey, type Keying } from "./AskKey";
import { ask, hasAsked, named, nudge, placeOf, spotNow } from "./asking";

const STEP = 20;
const WAYS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

export const AskBar = memo(function AskBar() {
  const helper = useStore((s) => s.helper !== false); // (while it is still being looked who is there, one can ask)
  const refused = useStore(whyNobody);
  const mine = useStore(isMine);
  const words = useStore((s) => s.asking);
  // (as words, so that this is only drawn again when it would say something else)
  const thing = useStore((s) => named(s, spotNow(s)));
  const place = useStore((s) => {
    const spot = spotNow(s);
    return spot ? placeOf(spot) : "";
  });
  const kind = useStore((s) => {
    const id = spotNow(s)?.about;
    return id ? s.doc?.objects[id]?.type : undefined;
  });
  /** what is explained under the field just now: where the words go, or whose key it is */
  const [about, setAbout] = useState<"words" | "key" | null>(() => (hasAsked() ? null : "words"));
  const line = useId();
  const [keying, setKeying] = useState<Keying>("");
  // A key was sent from here, and mine is the one the helper goes by now. (The room tells that to both of them over their
  // lines as well: what it answers to the key itself can be lost on the way.)
  const taken = keying === "sent" && helper && mine;
  useEffect(() => {
    if (!taken) return;
    setKeying("");
    goOn(".ask-bar input");
  }, [taken]);

  // (while one is being typed its field stays, whatever happens: the rest of it must not end up somewhere else)
  if ((keying && !taken) || (!helper && !words)) return <AskKey keying={setKeying} />;

  const say = (what: string) => {
    set({ asking: what });
    if (helper || what) return;
    // Nobody is there to ask, so the field goes with the last letter. What is in hand is let go of as well: one more press of
    // Backspace would put it away.
    select(null);
    set({ spot: null });
    goOn(".ask-key .ask-put");
  };
  /** (whoever pressed it from the keyboard is taken on to the button that is left, which has the answer read out) */
  const tell = (what: "words" | "key") => (e: React.MouseEvent) => {
    setAbout(what);
    if (!e.detail) goOn(".ask-more .ask-what:last-child");
  };

  // What goes along with the words, said plainly. When something of their own goes with it, it is always said.
  const goes =
    kind === "note"
      ? "your words go to claude, and this time also what this note says."
      : kind === "photo"
        ? "your words go to claude. it may also look at this photo, if it has to."
        : "your words go to claude, with where things are in the room. notes and photos stay blank to it unless you press on one, and it never sees or hears the two of you.";
  const own = kind === "note" || kind === "photo";
  const small = !helper || own || about === "words";
  return (
    <form
      className={`ask-bar ${place ? "at" : ""}`}
      onSubmit={(e) => {
        e.preventDefault();
        if (!helper) return;
        // (the button goes grey now: whoever pressed it from the keyboard is taken back to the field)
        const form = e.currentTarget;
        if (form.querySelector(".send:focus-visible")) form.querySelector("input")!.focus();
        if (ask()) setAbout(null);
      }}
    >
      <div className="ask-field">
        <input
          dir="auto"
          value={words}
          placeholder={thing ? `${thing}?` : place ? "what would you like here?" : "press a spot, then ask for it"}
          aria-label={thing ? `say what you would like done with ${thing}` : place ? `say what you would like here, ${place}` : "say what you would like in the room"}
          aria-describedby={small ? line : undefined}
          aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown"
          maxLength={ASK_WORDS}
          enterKeyHint="send"
          autoComplete="off"
          onChange={(e) => say(e.target.value)}
          onKeyDown={(e) => {
            const way = WAYS[e.key];
            if (way && !words && !e.metaKey && !e.ctrlKey && !e.altKey) {
              // nothing typed yet: the arrows carry the spot about the room
              e.preventDefault();
              const far = e.shiftKey ? STEP * 5 : STEP;
              nudge(way[0] * far, way[1] * far);
            } else if (e.key === "Escape") {
              // first the words go, then the spot, then the field is left
              e.stopPropagation();
              if (words) say("");
              else if (get().spot || get().selected) set({ spot: null, selected: null });
              else e.currentTarget.blur();
            }
          }}
        />
        <button className="send" aria-label="ask for it" disabled={!helper || !words.trim()}>
          <Icon name="send" />
        </button>
      </div>
      {small && (
        <p className="ask-goes" id={line}>
          {helper ? goes : `${refused || "there is no key for claude any more"}. your words stay here. empty the field, and you can put ${refused ? "in another" : "one in"}.`}
        </p>
      )}
      {helper && !own && (
        <>
          {about === "key" && <WhoseKey id={line} />}
          <div className="ask-more">
            {about === "key" && <TakeOut />}
            {about !== "words" && (
              <button type="button" className="ask-what" aria-describedby={line} onClick={tell("words")}>
                where do my words go?
              </button>
            )}
            {about !== "key" && (
              <button type="button" className="ask-what" aria-describedby={line} onClick={tell("key")}>
                whose key is it?
              </button>
            )}
          </div>
        </>
      )}
    </form>
  );
});
