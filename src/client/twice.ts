// A button for what cannot be taken back: the first press turns it into a question, and the second one does it. A double click,
// two quick taps and Enter held a little too long are one press, by somebody who cannot have read the question yet.
import type { KeyboardEvent, MouseEvent } from "react";

/** Before this is over, a press can only be the rest of the one that made it ask. */
const TO_READ_IT = 500;
let askedAt = 0;

/** For the button itself. `asking`: it is the question already. */
export const twice = (asking: boolean, ask: () => void, act: () => void) => ({
  onKeyDown: (e: KeyboardEvent) => {
    if (e.repeat && e.key === "Enter") e.preventDefault();
  },
  onClick: (e: MouseEvent) => {
    if (!asking) {
      askedAt = performance.now();
      ask();
    } else if (e.detail < 2 && performance.now() - askedAt > TO_READ_IT) act();
  },
});
