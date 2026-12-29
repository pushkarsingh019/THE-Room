// The sound of the record that is on. It is heard on the device that has the sound (see soundHere in call.ts), through
// the same speaker as the voices.
import { memo, useEffect, useRef } from "react";
import { soundHere } from "../call";
import { useStore } from "../store";
import { route } from "./player";

export const Sound = memo(function Sound() {
  // While the room is out of reach nobody can say who has the sound: then it stays where it was.
  const known = useStore((s) => (s.phase === "in" ? soundHere(s) : s.phase === "locked" ? false : null));
  const last = useRef(false);
  const here = (last.current = known ?? last.current);
  const sink = useStore((s) => s.sink);
  useEffect(() => route(here, sink), [here, sink]);
  return null;
});
