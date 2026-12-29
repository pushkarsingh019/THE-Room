// A window that one of you is showing, live on the wall for both. Unlike the other activities the room draws this one
// itself: its picture comes over the call. See show.ts for how it starts and stops.
import { memo, useEffect, useRef, useState } from "react";
import type { Obj } from "../shared/doc";
import { soundHere } from "./call";
import { Icon } from "./icons";
import { filmLight } from "./lifelike/run";
import { isBlack, lightOf } from "./picture";
import { reshape, setFilm, shownBy, stopShowing } from "./show";
import { select, set, toast, useStore } from "./store";

export const SharedWindow = memo(function SharedWindow({ obj }: { obj: Obj }) {
  const user = useStore((s) => shownBy(s)?.user ?? null);
  const session = useStore((s) => shownBy(s)?.session ?? null);
  const mine = !!user && !session;
  const me = useStore((s) => s.me);
  const name = useStore((s) => (user ? s.people?.[user].name : ""));
  const stream = useStore((s) => (mine ? s.show : session ? (s.shows[session] ?? null) : null));
  const quiet = useStore((s) => mine || !soundHere(s));
  const needTap = useStore((s) => s.needTap);
  const sink = useStore((s) => s.sink);
  const film = !!obj.props.state?.film;
  const whole = mine && (stream?.getVideoTracks()[0]?.getSettings() as any)?.displaySurface === "monitor";
  const glass = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [come, setCome] = useState(false);
  const [full, setFull] = useState(false);
  useEffect(() => {
    const change = () => setFull(!!glass.current && document.fullscreenElement === glass.current);
    document.addEventListener("fullscreenchange", change);
    return () => document.removeEventListener("fullscreenchange", change);
  }, []);

  useEffect(() => {
    const el = video.current;
    if (!el || !stream) return;
    const play = () => {
      if (el.srcObject !== stream) el.srcObject = stream;
      el.muted = quiet || el.dataset.silent === "yes";
      el.play().catch((e) => {
        if (e?.name !== "NotAllowedError" || el.muted) return;
        // the browser holds the sound back until this device is touched: show the picture meanwhile
        el.dataset.silent = "yes";
        el.muted = true;
        void el.play().catch(() => {});
        set({ needTap: true });
      });
    };
    play();
    stream.addEventListener("addtrack", play);
    return () => stream.removeEventListener("addtrack", play);
  }, [stream, quiet, needTap]);
  useEffect(() => {
    const el = video.current;
    if (!el || !stream) return;
    setCome(false);
    // (a page of text can rightly stay the same for an hour, so a window is not judged by whether its picture moves)
    const seen = () => {
      if (!el.videoWidth) return;
      setCome(true);
      if (mine) reshape(el.videoWidth / el.videoHeight);
    };
    seen();
    el.addEventListener("resize", seen);
    el.addEventListener("loadeddata", seen);
    return () => {
      el.removeEventListener("resize", seen);
      el.removeEventListener("loadeddata", seen);
    };
  }, [stream, mine]);
  useEffect(() => {
    void (video.current as any)?.setSinkId?.(sink).catch(() => {});
  }, [sink, stream]);

  // The light of the film falls on the table. And whoever shows it is told, once, if all that comes through is black.
  const told = useRef<MediaStream | null>(null);
  useEffect(() => {
    if (!stream || !(film || mine)) return;
    const c = document.createElement("canvas");
    [c.width, c.height] = [32, 18];
    const g = c.getContext("2d", { willReadFrequently: true })!;
    let dark = 0;
    const timer = setInterval(
      () => {
        const el = video.current;
        if (!el || !el.videoWidth || document.hidden) return;
        g.drawImage(el, 0, 0, 32, 18);
        const px = g.getImageData(0, 0, 32, 18).data;
        if (film) filmLight(lightOf(px));
        if (!mine || told.current === stream) return;
        // a protected film leaves a black hole in the middle of a page whose buttons can still be seen
        const black = isBlack(film ? g.getImageData(6, 4, 20, 9).data : px);
        if (!black) dark = 0;
        else if ((dark ||= performance.now()) && performance.now() - dark > 8000) {
          told.current = stream;
          toast("It comes through black. Some films, like those on Netflix, are protected and can't be shown this way.");
        }
      },
      film ? 200 : 1000,
    );
    return () => clearInterval(timer);
  }, [stream, film, mine]);

  if (!user) return null;
  const fill = () => {
    select(null); // (so that no key pressed while watching can put it away)
    const el = glass.current as any;
    const v = video.current as any;
    if (document.fullscreenElement) void document.exitFullscreen();
    else if (el?.requestFullscreen) void el.requestFullscreen().catch(() => {});
    else v?.webkitEnterFullscreen?.(); // an iPhone only lets the picture itself fill the screen
  };
  return (
    <div className="activity activity-window">
      <div className="activity-head">
        <span className="activity-title">{user === me ? "your window" : `${name}'s window`}</span>
        <span className="window-gap" />
        <button className={film ? "on" : ""} data-nodrag aria-pressed={film} title={film ? "back to sharp text, and the lights up" : "smoother pictures, and the lights go down"} onClick={() => setFilm(!film)}>
          this is a film
        </button>
        <button data-nodrag aria-label="fill my screen with it" title="fill my screen with it" onClick={fill}>
          <Icon name="whole" />
        </button>
        {mine && (
          <button data-nodrag onClick={stopShowing}>
            stop
          </button>
        )}
      </div>
      {/* while it fills the screen, hands on it are not hands on the room behind it */}
      <div className="window-glass" ref={glass} data-ui={full ? "" : undefined}>
        <video ref={video} data-window={user} autoPlay playsInline muted style={{ opacity: come && !whole ? 1 : 0 }} />
        {/* the whole screen has this room on it, and in that the whole screen, and so on */}
        {whole && <p>Your whole screen is on the wall.</p>}
        {!come && !whole && <p>{user === me && !mine ? "This is showing from your other device." : ""}</p>}
        <button className="window-back" data-nodrag onClick={fill}>
          back to the room
        </button>
      </div>
      <div className="activity-frame" aria-hidden />
    </div>
  );
});
