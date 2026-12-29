// "Camera and sound": which camera, microphone and speaker this device uses, and whether you can be heard.
import { useEffect, useRef, useState } from "react";
import { choose, tryMic } from "./call";
import { get, useStore, type Picks } from "./store";

const KINDS: { what: keyof Picks; kind: MediaDeviceKind; title: string; plain: string }[] = [
  { what: "cam", kind: "videoinput", title: "camera", plain: "camera" },
  { what: "mic", kind: "audioinput", title: "microphone", plain: "microphone" },
  { what: "out", kind: "audiooutput", title: "speaker", plain: "speaker" },
];
const canChooseSpeaker = "setSinkId" in HTMLMediaElement.prototype;

/** "FaceTime HD Camera (05ac:8514)" is a FaceTime HD Camera to everybody but the computer. */
const plainName = (d: MediaDeviceInfo, i: number, plain: string) => d.label.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i, "") || `${plain} ${i + 1}`;

export function Devices() {
  const picks = useStore((s) => s.picks);
  const mic = useStore((s) => s.mic);
  const cam = useStore((s) => s.cam);
  const [all, setAll] = useState<MediaDeviceInfo[]>([]);
  const [trying, setTrying] = useState<MediaStream | null>(null);
  const voice = useStore((s) => s.voice);

  useEffect(() => {
    let gone = false;
    const list = () =>
      void navigator.mediaDevices
        ?.enumerateDevices?.()
        .then((l) => !gone && setAll(l))
        .catch(() => {});
    list();
    navigator.mediaDevices?.addEventListener?.("devicechange", list);
    return () => {
      gone = true;
      navigator.mediaDevices?.removeEventListener?.("devicechange", list);
    };
  }, [cam, mic, trying]); // (a browser only says what things are called once it has let the page use one)

  // a microphone that is only being tried is let go as soon as you are done here, or once it is really on
  useEffect(() => () => trying?.getTracks().forEach((t) => t.stop()), [trying]);
  useEffect(() => {
    if (mic) setTrying(null);
  }, [mic]);
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => void (open.current = false);
  }, []);
  const tryIt = async () => {
    const s = await tryMic();
    // (it takes a moment to open: by then this may be closed, or the microphone really on)
    if (open.current && !get().mic) setTrying(s);
    else s?.getTracks().forEach((t) => t.stop());
  };
  useEffect(() => {
    if (trying) void tryIt();
  }, [picks.mic]);

  const hearing = mic ? voice : trying;
  return (
    <div className="devices">
      {KINDS.map(({ what, kind, title, plain }) => {
        if (what === "out" && !canChooseSpeaker) return null;
        // the browser lists its own "default" beside the real ones: that is our first choice already
        const list = all.filter((d) => d.kind === kind && d.deviceId !== "default" && d.deviceId !== "communications");
        const named = list.filter((d) => d.deviceId);
        if (what === "out" && !named.length) return null;
        const picked = named.some((d) => d.deviceId === picks[what]) ? picks[what] : "";
        return (
          <section key={what} role="radiogroup" aria-label={title}>
            <h3>{title}</h3>
            <Choice on={!picked} name="whatever this device uses" pick={() => choose(what, "")} />
            {named.map((d, i) => (
              <Choice key={d.deviceId} on={picked === d.deviceId} name={plainName(d, i, plain)} pick={() => choose(what, d.deviceId)} />
            ))}
            {!named.length && list.length > 0 && <p className="hint">Turn your {plain} on once, and what is plugged in is listed here.</p>}
            {what === "mic" &&
              (hearing ? (
                <Level stream={hearing} sent={mic} />
              ) : (
                <button className="try" onClick={() => void tryIt()}>
                  try the microphone
                </button>
              ))}
            {what === "out" && <p className="hint">For voices, records and a shared window. A YouTube film follows the computer's own choice.</p>}
          </section>
        );
      })}
    </div>
  );
}

function Choice({ on, name, pick }: { on: boolean; name: string; pick: () => void }) {
  return (
    <button className={`choice ${on ? "on" : ""}`} role="radio" aria-checked={on} onClick={pick}>
      <i />
      <span>{name}</span>
    </button>
  );
}

const LAMPS = 13;
/** How loud you are, as a small string of lamps: speak, and they come on. */
function Level({ stream, sent }: { stream: MediaStream; sent: boolean }) {
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    let ac: AudioContext | null = null;
    try {
      ac = new AudioContext();
      void ac.resume();
      const ear = ac.createAnalyser();
      ear.fftSize = 1024;
      ac.createMediaStreamSource(stream).connect(ear);
      const wave = new Float32Array(ear.fftSize);
      let level = 0;
      const draw = () => {
        raf = requestAnimationFrame(draw);
        ear.getFloatTimeDomainData(wave);
        let sum = 0;
        for (const v of wave) sum += v * v;
        // from a whisper (-60 dB) to a raised voice (-12 dB); up at once, down gently
        const now = Math.max(0, Math.min(1, (10 * Math.log10(sum / wave.length + 1e-9) + 60) / 48));
        level = Math.max(now, level - 0.018);
        const lit = Math.round(level * LAMPS);
        if (!row.current) return;
        row.current.dataset.level = String(lit);
        for (let i = 0; i < row.current.children.length; i++) row.current.children[i]!.classList.toggle("on", i < lit);
      };
      draw();
    } catch {}
    return () => {
      cancelAnimationFrame(raf);
      void ac?.close().catch(() => {});
    };
  }, [stream]);
  return (
    <>
      <div className="level" ref={row} aria-hidden>
        {Array.from({ length: LAMPS }, (_, i) => (
          <i key={i} />
        ))}
      </div>
      <p className="hint">{sent ? "Speak, and the lamps come on. This is what they hear." : "Speak, and the lamps come on. Only you: nothing is sent while the microphone is off."}</p>
    </>
  );
}
