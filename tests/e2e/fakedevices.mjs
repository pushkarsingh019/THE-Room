// Stand-ins for cameras, microphones and speakers that can be paused, silenced, unplugged and plugged in again, for
// the things that happen to real ones. Each camera has a colour of its own and draws somebody sitting in front of it.
//   window.__devices.list          what is plugged in now
//   window.__devices.unplug(id)    pull it out: its track ends and the browser says that the devices changed
//   window.__devices.plug(device)  and put it back
//   window.__devices.asked         every request the room has made
//   window.__devices.paused = true the camera sends no pictures (a line that has stalled looks the same)
//   window.__devices.slow = 600   opening one takes this long, as it does with a real camera
//   window.__devices.hush("video", true)   the system silences it, as a phone does when it rings
export const LAPTOP = [
  { kind: "videoinput", deviceId: "cam-built-in", label: "FaceTime HD Camera (05ac:8514)", colour: "#c03030" },
  { kind: "videoinput", deviceId: "cam-desk", label: "Desk camera", colour: "#3030c0" },
  { kind: "audioinput", deviceId: "mic-built-in", label: "Laptop microphone" },
  { kind: "audioinput", deviceId: "mic-headset", label: "Headset" },
  { kind: "audiooutput", deviceId: "out-built-in", label: "Laptop speakers" },
  { kind: "audiooutput", deviceId: "out-headset", label: "Headset" },
];
export const PHONE = [
  { kind: "videoinput", deviceId: "cam-front", label: "Front camera", colour: "#30a030", facingMode: "user" },
  { kind: "videoinput", deviceId: "cam-back", label: "Back camera", colour: "#c0a020", facingMode: "environment" },
  { kind: "audioinput", deviceId: "mic-phone", label: "Phone microphone" },
];

export const standInDevices = (context, list = LAPTOP) =>
  context.addInitScript((list) => {
    const live = new Map(); // track -> the device it comes from
    const d = (window.__devices = {
      list,
      asked: [],
      slow: 0,
      paused: false,
      used: (kind) => [...live].filter(([t]) => t.kind === kind && t.readyState === "live").map(([, x]) => x.deviceId),
      unplug(id) {
        d.list = d.list.filter((x) => x.deviceId !== id);
        for (const [t, from] of live) {
          if (from.deviceId !== id || t.readyState !== "live") continue;
          t.stop();
          t.dispatchEvent(new Event("ended"));
        }
        navigator.mediaDevices.dispatchEvent(new Event("devicechange"));
      },
      plug(x) {
        d.list = [...d.list, x];
        navigator.mediaDevices.dispatchEvent(new Event("devicechange"));
      },
      hush(kind, on) {
        d.paused = on;
        for (const t of live.keys()) if (t.kind === kind && t.readyState === "live") t.dispatchEvent(new Event(on ? "mute" : "unmute"));
      },
    });
    const pick = (kind, want) => {
      const all = d.list.filter((x) => x.kind === kind);
      const ideal = (v) => (v && typeof v === "object" ? (v.ideal ?? v.exact) : v);
      return all.find((x) => x.deviceId === ideal(want.deviceId)) ?? all.find((x) => x.facingMode && x.facingMode === ideal(want.facingMode)) ?? all[0];
    };
    const camera = (from) => {
      const c = document.createElement("canvas");
      [c.width, c.height] = [640, 480];
      const g = c.getContext("2d", { alpha: false });
      let n = 0;
      const draw = () => {
        if (d.paused) return;
        n++;
        g.fillStyle = from.colour;
        g.fillRect(0, 0, 640, 480);
        const [sway, nod] = [9 * Math.sin(n / 21), 4 * Math.cos(n / 15)];
        const oval = (colour, x, y, w, h) => ((g.fillStyle = colour), g.beginPath(), g.ellipse(x, y, w, h, 0, 0, 7), g.fill());
        oval("#55667c", 320 + sway / 2, 507, 165, 173);
        oval("#d9a684", 320 + sway, 267 + nod, 62, 110);
        oval("#2f2630", 320 + sway, 187 + nod, 70, 53);
        g.fillStyle = "#2f2630";
        g.fillRect(292 + sway, 257 + nod, 12, 9);
        g.fillRect(336 + sway, 257 + nod, 12, 9);
        g.fillStyle = "#8c3f3a";
        g.fillRect(300 + sway, 320 + nod, 40, 5);
        g.fillStyle = "#fff"; // on the left of what the camera sees, to tell a mirror from a window
        g.fillRect(0, 0, 60, 60);
      };
      draw();
      const timer = setInterval(draw, 40);
      const s = c.captureStream(25);
      const t = s.getVideoTracks()[0];
      const stop = t.stop.bind(t);
      t.stop = () => (clearInterval(timer), stop());
      return [s, t];
    };
    const microphone = () => {
      const ac = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ac.createOscillator();
      const vol = ac.createGain();
      const out = ac.createMediaStreamDestination();
      vol.gain.value = 0.2;
      osc.connect(vol).connect(out);
      osc.start();
      void ac.resume();
      return [out.stream, out.stream.getAudioTracks()[0]];
    };
    const give = async (want) => {
      d.asked.push(JSON.parse(JSON.stringify(want)));
      if (d.slow) await new Promise((r) => setTimeout(r, d.slow));
      const kind = want.video ? "videoinput" : "audioinput";
      const from = pick(kind, want.video || want.audio);
      if (!from) throw new DOMException("Requested device not found", "NotFoundError");
      if (want.video && d.used("video").length && list.some((x) => x.facingMode)) throw new DOMException("Could not start video source", "NotReadableError"); // a phone opens one at a time
      const [s, t] = want.video ? camera(from) : microphone();
      const settings = t.getSettings.bind(t);
      t.getSettings = () => ({ ...settings(), deviceId: from.deviceId, ...(from.facingMode ? { facingMode: from.facingMode } : {}) });
      live.set(t, from);
      return s;
    };
    // on the prototype: Safari's engine ignores a plain assignment on the object itself
    const put = (name, value) => Object.defineProperty(MediaDevices.prototype, name, { value, configurable: true, writable: true });
    put("getUserMedia", give);
    put("enumerateDevices", async () => d.list.map((x) => ({ groupId: "", ...x })));
    HTMLMediaElement.prototype.setSinkId = async function (id) {
      this.dataset.sink = id;
    };
  }, list);
