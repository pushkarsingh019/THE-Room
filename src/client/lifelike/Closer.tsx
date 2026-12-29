// The button beside "back to my window": over to the middle of the sofa, or back to your own side of it.
import { useStore } from "../store";
import { canCloser, movedCloser } from "./seat-place";
import { closerOrBack } from "./sofa";
import { onSofa } from "./whereis";

export function Closer() {
  const sofa = useStore((s) => onSofa(s, s.me));
  const close = useStore(movedCloser);
  const can = useStore(canCloser);
  if (!sofa || (!close && !can)) return null;
  const name = close ? "back to my side" : "move closer";
  return (
    <button aria-label={name} title={name} onClick={closerOrBack}>
      {/* two people, near or a little apart */}
      <svg className="icon" width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {close ? (
          <path d="M6 7a2.200 2.200 0 1 0 0 4.400a2.200 2.200 0 0 0 0-4.400zM18 7a2.200 2.200 0 1 0 0 4.400a2.200 2.200 0 0 0 0-4.400zM2.200 19v-1.200a3.800 3.800 0 0 1 7.600 0V19M14.200 19v-1.200a3.800 3.800 0 0 1 7.600 0V19" />
        ) : (
          <path d="M8.200 6a2.600 2.600 0 1 0 0 5.200a2.600 2.600 0 0 0 0-5.200zM15.800 6a2.600 2.600 0 1 0 0 5.200a2.600 2.600 0 0 0 0-5.200zM3 19v-1a4.600 4.600 0 0 1 9-1.400a4.600 4.600 0 0 1 9 1.400v1" />
        )}
      </svg>
    </button>
  );
}
