import { createRoot } from "react-dom/client";
import { App } from "./App";
import { stayAwake } from "./awake";
import { startCall } from "./call";
import { furniture } from "./lifelike/Backdrop";
import { playDeck } from "./music/deck";
import { startMusic } from "./music/music";
import { startShow } from "./show";
import { change, connect, get, select, setView } from "./store";
import { blanket } from "./lifelike/throw/keep";
import { startVoice } from "./voice";

startCall();
startShow();
startVoice();
startMusic();
stayAwake();
connect();
createRoot(document.getElementById("root")!).render(<App />);

// handy when something looks off: the room's state, from the browser console
(window as any).__room = get;
(window as any).__pick = select;
(window as any).__furniture = furniture;
(window as any).__blanket = () => blanket;
(window as any).__deck = playDeck;
// put a thing somewhere exactly (used for taking pictures of the room)
(window as any).__arrange = (id: string, x: number, y: number, rot?: number) =>
  change([{ op: "patch", id, set: { x, y, ...(typeof rot === "number" ? { rot } : {}) } }]);
// look at one part of it closely (also for taking pictures)
(window as any).__look = setView;
