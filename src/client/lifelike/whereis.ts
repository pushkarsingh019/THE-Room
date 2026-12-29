// Whether somebody is on the sofa or in their window, on this screen: from what they chose, and nothing else (stay.ts).
import { useEffect, useState } from "react";
import type { UserId } from "../../shared/doc";
import { faceOf } from "../call";
import { useStore, type State } from "../store";
import { choiceOf } from "./seat-place";
import { placeFor } from "./stay";

/** (of somebody's two devices it is the one whose picture is shown that counts, also while the other is just taking over) */
export function chose(s: State, user: UserId): boolean {
  const face = s.me === user ? null : faceOf(s, user);
  return face ? !!s.peers[face]?.seat : choiceOf(s, user).at;
}
export const onSofa = (s: State, user: UserId | null) => !!user && placeFor(chose(s, user), !!s.unable) === "sofa";

/**
 * The same, from the moment they have sat down there: your buttons stay in your window until then, or the microphone would
 * be gone from under your hand when you have just turned the camera on.
 */
export function useSatDown(user: UserId | null): boolean {
  const sofa = useStore((s) => onSofa(s, user));
  const seen = useStore((s) => !!user && s.seated[user]);
  const [sat, setSat] = useState(false);
  useEffect(() => setSat((was) => sofa && (was || seen)), [sofa, seen]);
  return sofa && (sat || seen);
}
