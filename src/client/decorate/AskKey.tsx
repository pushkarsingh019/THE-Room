// The key for Claude, in the tray. Until one of the two puts one in, everything is done by hand, and this stands where the
// field for asking would be. It goes to the room once: after that it is nowhere on this page, and nobody gets it back.
// Either of the two can take it out again.
import { memo, useEffect, useId, useRef, useState } from "react";
import { Icon } from "../icons";
import { get, safeReload, set, useStore, type State } from "../store";
import { twice } from "../twice";

/** Put this key in, or take out the one there is. What comes back is what to tell them when that did not work. */
async function toTheRoom(key: string | null): Promise<string | null> {
  const { me } = get();
  const res = await fetch("/api/helper", {
    method: key === null ? "DELETE" : "PUT",
    headers: { "content-type": "application/json", ...(me ? { "x-room-member": me } : {}) },
    body: key === null ? undefined : JSON.stringify({ key }),
    signal: AbortSignal.timeout(30_000), // (the room itself gives Claude twenty seconds. After that the answer was lost on the way)
  }).catch(() => null);
  if (res?.status === 409) safeReload("Your sign-in changed, and storage is full — save unsynced edits before reloading.", true);
  if (!res?.ok) return (await res?.json().catch(() => null))?.error ?? "the room cannot be reached just now. try again in a minute?";
  // (both are told by the room as well, but that can come a moment later than this)
  set(key === null ? { helper: false, helperOf: null } : { helper: true, helperOf: me });
  return null;
}

/** What had the keyboard is gone now: on to what stands in its place. (Whoever is writing elsewhere by then is left there.) */
export const goOn = (to: string) => requestAnimationFrame(() => document.activeElement === document.body && document.querySelector<HTMLElement>(to)?.focus());

export const isMine = (s: State) => s.helperOf === s.me;
const theirName = (s: State) => (s.helperOf ? (s.people?.[s.helperOf].name ?? "") : "");
/** Why there is nobody to ask: Claude has stopped taking the key there is, or there is none. */
export const whyNobody = (s: State) => (!s.helperOf ? "" : `claude does not take ${isMine(s) ? "your key" : `${theirName(s)}'s key`} any more`);

/** What goes on in the field for the key: something is being typed into it, or that has been sent to the room. */
export type Keying = "" | "typed" | "sent";

export const AskKey = memo(function AskKey({ keying }: { keying(now: Keying): void }) {
  const refused = useStore(whyNobody);
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState("");
  const [trying, setTrying] = useState(false);
  const [wrong, setWrong] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const line = useId();
  useEffect(() => void (open && field.current?.focus()), [open]);
  const enter = (k: string) => {
    keying("typed");
    setKey(k);
    setWrong("");
  };
  // A whole key that is pasted takes the place of what is in the field, where the wrong one may still be. And it finds its way
  // there from the link too, which has the keyboard when somebody comes back from making one.
  useEffect(() => {
    if (!open || trying) return;
    const paste = (e: ClipboardEvent) => {
      const text = e.clipboardData?.getData("text/plain").trim() ?? "";
      const at = document.activeElement?.closest("input, textarea, [contenteditable]");
      if (!/^sk-ant-\S+$/.test(text) || (at && at !== field.current)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      enter(text);
      field.current?.focus();
    };
    addEventListener("paste", paste, true);
    return () => removeEventListener("paste", paste, true);
  }, [open, trying]);

  const close = () => {
    if (trying) return; // (it is on its way, and cannot be called back)
    setOpen(false);
    setKey("");
    setWrong("");
    keying("");
    goOn(".ask-key .ask-put, .ask-bar input"); // (the other's may have been taken meanwhile)
  };

  if (!open)
    return (
      <div className="ask-key">
        <p className="ask-by-hand">{refused ? `${refused}. by hand you can still change everything.` : "by hand you can change everything here. to ask for it in words, the room needs a key for claude."}</p>
        <div className="ask-more">
          <button type="button" className="ask-put" onClick={() => setOpen(true)}>
            <Icon name="key" size={18} /> {refused ? "put in another" : "put in a key"}
          </button>
          {refused && <TakeOut />}
        </div>
      </div>
    );
  return (
    <form
      className="ask-key"
      onSubmit={async (e) => {
        e.preventDefault();
        if (trying || !key.trim()) return;
        // (the button goes grey now. The keyboard goes back to the field, or the next key would be for what is in hand)
        field.current?.focus();
        keying("sent");
        setTrying(true);
        setWrong("");
        const no = await toTheRoom(key);
        setTrying(false);
        if (no) setWrong(no);
      }}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        close();
      }}
    >
      <div className="ask-field">
        <input
          ref={field}
          type="password"
          value={key}
          placeholder="sk-ant-…"
          aria-label="the key for claude"
          aria-describedby={line}
          readOnly={trying}
          maxLength={400}
          enterKeyHint="send"
          autoComplete="off"
          onChange={(e) => enter(e.target.value)}
        />
        <button className="send" aria-label="put it in" disabled={trying || !key.trim()}>
          <Icon name="send" />
        </button>
      </div>
      <p className={`ask-goes ${wrong ? "wrong" : ""}`} id={line} role="status">
        {trying ? (
          "asking claude whether it takes this key…"
        ) : wrong ? (
          wrong
        ) : (
          <>
            you make one at{" "}
            <a href="https://platform.claude.com/keys/api-keys" target="_blank" rel="noreferrer">
              platform.claude.com
            </a>
            . it is paid by use, about two cents for each thing either of you asks for. a claude subscription is something else, though some bring credit for it. the key stays on the computer the room lives on, and is never shown again.
          </>
        )}
      </p>
      <div className="ask-more">
        <button type="button" className="ask-what" disabled={trying} onClick={close}>
          never mind
        </button>
      </div>
    </form>
  );
});

/** Whose key it is that the two of you ask by, and who therefore pays. */
export function WhoseKey({ id }: { id: string }) {
  const mine = useStore(isMine);
  const name = useStore(theirName);
  return <p className="ask-goes" id={id}>{mine ? "the key for claude is yours. you pay for what either of you asks for: about two cents each time." : `the key for claude is ${name}'s, who pays for what either of you asks for: about two cents each time.`}</p>;
}

export function TakeOut() {
  const [sure, setSure] = useState(false);
  const [wrong, setWrong] = useState("");
  const out = async () => {
    const no = await toTheRoom(null);
    if (no) return setWrong(no);
    goOn(".ask-key .ask-put");
  };
  return (
    <>
      <button type="button" className={sure ? "danger" : "ask-what"} {...twice(sure, () => setSure(true), out)}>
        {sure ? "take it out for both of you?" : "take it out"}
      </button>
      {wrong && (
        <p className="ask-goes wrong" role="alert">
          {wrong}
        </p>
      )}
    </>
  );
}
