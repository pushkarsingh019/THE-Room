// What is measured, which way is better, and how much it has to change before anybody would care.

/**
 * `least`: a smaller change than this (as a share of before) is no reason to do anything. `by` is the same in the number's
 * own unit; with both, the larger counts.
 * `keeps`: not something to make better, but something no change may make worse. It has to be shown that it did not.
 * `guard`: may be the target, and when it is not, it is one of those that have to be kept.
 * `never`: more than this must not happen in any run at all.
 */
export const METRICS = {
  // ---- opening the room
  "open.first.ms": { what: "a first visit: from the address to a painted room one can see", better: "less", least: 0.1 },
  "open.first.kb": { what: "what a first visit downloads, until nothing more comes", better: "less", least: 0.03 },
  "open.again.ms": { what: "every visit after that", better: "less", least: 0.1 },
  "open.again.kb": { what: "what it downloads then", better: "less", least: 0.1, by: 2 },
  "update.ms": { what: "the first visit after one line of the app was changed", better: "less", least: 0.1 },
  "update.kb": { what: "what it downloads then", better: "less", least: 0.03 },
  // ---- being in it, alone
  "work.day.ms": { what: "work of the page in each second, by day, with nothing going on", better: "less", least: 0.1, by: 2 },
  "work.day.paints": { what: "how often the leaves outside are painted in each second then", better: "more", least: 0.2, keeps: true },
  "work.night.ms": { what: "the same work at night", better: "less", least: 0.1, by: 2 },
  "work.record.ms": { what: "at night with a record turning", better: "less", least: 0.1, by: 2 },
  "work.record.fps": { what: "how smoothly it turns", better: "more", least: 0.1, keeps: true },
  "work.looking.each": { what: "work of the page for one frame while looking about", better: "less", least: 0.1 },
  "work.looking.fps": { what: "frames in a second then", better: "more", least: 0.1, guard: true },
  "work.looking.gap95": { what: "the wait between two painted frames, but for the slowest 5 %", better: "less", least: 0.15 },
  "work.looking.sharp": { what: "the fewest pixels it was painted with then, to one of the page", better: "more", least: 0.05, keeps: true },
  // ---- what the page holds on to
  "memory.chip.mb": { what: "alone at night: what is laid aside on the graphics chip, by its size on paper", better: "less", least: 0.03, by: 2 },
  "memory.page.mb": { what: "and what the page itself keeps, after throwing away what it does not need", better: "less", least: 0.1, by: 2 },
  "memory.table.mb": { what: "both of these while two sit at the table, on the screen that has more (not the thread that cuts them out)", better: "less", least: 0.05, by: 3 },
  // ---- the two of them
  "drag.half.ms": { what: "a note is pulled along: from the hand of one until it moves on the screen of the other", better: "less", by: 10 },
  "drag.slow.ms": { what: "the same, one of the slowest in 25", better: "less", by: 20 },
  "drag.steps": { what: "pulled along without a stop: how many steps of it the other one sees in a second", better: "more", least: 0.15, guard: true },
  "drag.still.ms": { what: "and how long it stands still between two of them, but for the slowest 5 %", better: "less", least: 0.15 },
  "table.sit.ms": { what: "from the camera button until both sit at the table on both screens", better: "less", least: 0.1 },
  "table.ms": { what: "work of the page in each second while both sit there, on the screen that has more of it", better: "less", least: 0.1 },
  "table.cuts": { what: "outlines of people that came back in a second, on the screen that has fewer", better: "more", least: 0.2, keeps: true },
  "table.fine": { what: "how fine those outlines are (dots in one)", better: "more", least: 0.05, keeps: true },
  "table.cut.ms": { what: "how long one takes, on the slower screen", better: "less", least: 0.1 },
  "table.cut.slow.ms": { what: "but for the slowest 5 %", better: "less", least: 0.15 },
  "table.there": { what: "of the time, how much both sit there on both screens (%)", better: "more", by: 3, keeps: true },
  "table.video.fps": { what: "pictures of the other one that arrive in a second, on the worse screen", better: "more", least: 0.15, keeps: true },
  "table.video.px": { what: "how many dots those have", better: "more", least: 0.1, keeps: true },
  // ---- a line that drops
  "mend.back.ms": { what: "after the line is back, until everything both did has got through; the mean of several times", better: "less", least: 0.15 },
  "mend.silent.ms": { what: "the line of one goes silent without a word: until what they do gets through again", better: "less", least: 0.15 },
  "mend.restart.ms": { what: "the room itself starts again: until what one does gets through", better: "less", least: 0.25 },
  "mend.knocks": { what: "how often the pages tried to get back in while there was no line", better: "less", least: 0.5, by: 10, keeps: true },
  "mend.lost": { what: "things that are not as they were left: on either screen, or for somebody who comes in afterwards", better: "less", never: 0 },
  // ---- what must not be given up for it
  "look.day.sharp": { what: "pixels the room is painted with when nothing moves, to one of the page", better: "more", least: 0.01, keeps: true },
  "look.night.sharp": { what: "the same at night", better: "more", least: 0.01, keeps: true },
  errors: { what: "errors in the pages", better: "less", never: 0 },
};
/** The parts of a measurement, in the order they are done. */
export const PARTS = ["open", "update", "look", "work", "drag", "table", "mend"];

/**
 * Two ways of living in the room. `climb` is the one to work with. `held` is only looked at to see whether what helped
 * there helps anywhere else: another screen, other hours, a fuller wall, a slower computer and a worse line.
 * `gaps` are how long the line is gone, in seconds. A page knocks after 0.25, 0.75, 1.75, 3.75, 7.75 and 11.75 seconds; these
 * end between two of them, or a few milliseconds would decide whether it waits four seconds more.
 * (Twice as slow is about a laptop from 2020. At four times a page has no time left at the table, and whether anybody sits
 * down is luck. `patient`: nobody is sent back to their window for being slow. Both people are on this one Mac here and
 * share its chip, which they never do at home, and were sent back for that half of the time.)
 */
export const SETS = {
  climb: { rtt: 120, mbit: 25, screen: { width: 1440, height: 900 }, density: 2, slower: 1, day: 10, night: 23, notes: 12, gaps: [1.25, 2.75, 5.75, 9.75], patient: true },
  held: { rtt: 260, mbit: 8, screen: { width: 1180, height: 760 }, density: 1, slower: 2, day: 16.5, night: 21.5, notes: 34, gaps: [1.25, 2.75, 5.75, 9.75, 13.75], patient: true },
};
