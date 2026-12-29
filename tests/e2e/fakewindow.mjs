// A stand-in for the browser's "what do you want to show?": it hands back a drawn page of text, or a drawn film, with
// sound. Real capture would need permission to record this computer's screen.
//   window.__next = { kind: "text" | "film" | "black", w, h, sound, refuse, surface }   what the next press gives back
//   window.__shown                                                                      what was asked for, and given
export const standInWindow = (context, first = {}) =>
  context.addInitScript((first) => {
    window.__next = first;
    window.__shown = [];
    const text = "The room is a place for two people. It never rings, and nobody has to answer. Whatever hangs on the wall was put there by one of you, and either of you can move it.";
    const draw = (g, w, h, kind, n) => {
      if (kind === "black") {
        g.fillStyle = "#000";
        return g.fillRect(0, 0, w, h);
      }
      if (kind === "film") {
        // a sunset over the sea, slowly moving
        const sky = g.createLinearGradient(0, 0, 0, h * 0.62);
        for (const [i, c] of ["#2a1e4a", "#8f3b5e", "#f0793a", "#ffd27a"].entries()) sky.addColorStop(i / 3, c);
        g.fillStyle = sky;
        g.fillRect(0, 0, w, h * 0.62);
        g.fillStyle = "#fff1c4";
        g.beginPath();
        g.arc(w * 0.62, h * 0.5 + Math.sin(n / 60) * 8, h * 0.075, 0, 7);
        g.fill();
        const sea = g.createLinearGradient(0, h * 0.62, 0, h);
        sea.addColorStop(0, "#c65a3c");
        sea.addColorStop(1, "#1c1636");
        g.fillStyle = sea;
        g.fillRect(0, h * 0.62, w, h * 0.38);
        for (let i = 0; i < 60; i++) {
          g.fillStyle = `rgb(255 210 130 / ${0.08 + 0.3 * Math.abs(Math.sin(i * 7.1 + n / 9))})`;
          g.fillRect(w * 0.62 + Math.sin(i * 3.7 + n / 23) * w * 0.02 * (i / 8) - 40, h * (0.63 + i * 0.006), 80 + i * 3, 3);
        }
        g.fillStyle = "#120d22";
        g.beginPath();
        g.moveTo(0, h);
        for (let x = 0; x <= w; x += 20) g.lineTo(x, h * 0.86 - Math.sin(x / 260) * h * 0.1 - Math.sin(x / 47) * 6);
        g.lineTo(w, h);
        return g.fill();
      }
      g.fillStyle = "#fbfaf7";
      g.fillRect(0, 0, w, h);
      g.fillStyle = "#e9e6df";
      g.fillRect(0, 0, w, h * 0.06);
      g.fillStyle = "#211d1a";
      g.font = `700 ${h * 0.05}px Georgia, serif`;
      g.fillText("A plan for the weekend", w * 0.08, h * 0.18);
      g.font = `${h * 0.021}px Georgia, serif`;
      for (let i = 0; i < 24; i++) g.fillText(text.slice((i * 13) % 40).slice(0, 118), w * 0.08, h * (0.25 + i * 0.029));
      g.fillStyle = n % 40 < 20 ? "#211d1a" : "#fbfaf7"; // a cursor, so that something moves
      g.fillRect(w * 0.08, h * 0.955, 3, h * 0.025);
    };
    const show = async (asked) => {
      const o = { kind: "text", w: 1600, h: 1000, sound: true, ...window.__next };
      window.__shown.push({ asked: JSON.parse(JSON.stringify(asked ?? null)), active: navigator.userActivation?.isActive ?? null });
      if (o.refuse) throw new DOMException("Permission denied", "NotAllowedError");
      const c = document.createElement("canvas");
      c.width = o.w;
      c.height = o.h;
      const g = c.getContext("2d", { alpha: false });
      let n = 0;
      draw(g, c.width, c.height, o.kind, n);
      const timer = setInterval(() => draw(g, c.width, c.height, o.kind, ++n), 1000 / 30);
      const s = c.captureStream(30);
      const v = s.getVideoTracks()[0];
      const settings = v.getSettings.bind(v);
      v.getSettings = () => ({ ...settings(), width: c.width, height: c.height, displaySurface: o.surface ?? "browser" });
      const stop = v.stop.bind(v);
      v.stop = () => (clearInterval(timer), stop());
      if (o.sound) {
        const ac = new (window.AudioContext || window.webkitAudioContext)();
        const osc = ac.createOscillator();
        const vol = ac.createGain();
        const out = ac.createMediaStreamDestination();
        vol.gain.value = 0.1;
        osc.connect(vol).connect(out);
        osc.start();
        void ac.resume();
        s.addTrack(out.stream.getAudioTracks()[0]);
      }
      window.__window = { stream: s, canvas: c, resize: (w, h) => ((c.width = w), (c.height = h)) };
      return s;
    };
    Object.defineProperty(MediaDevices.prototype, "getDisplayMedia", { value: show, configurable: true, writable: true });
  }, first);
