# How fast the room is

These are not tests. They measure the room, and say whether a change made it faster without giving something up for it.

```bash
bun scripts/build.ts && node scripts/perf/measure.mjs     # every number, once
node scripts/perf/measure.mjs --only open,drag            # some parts: open update look work drag table mend
node scripts/perf/compare.mjs --before <checkout> --after <checkout> --target update.kb
node scripts/perf/compare.mjs --before . --after .        # the same twice: how much the numbers move by themselves
```

## From an idea to a proposal

You need a Mac with Chrome, `bun`, `node` 22 or later and `ffmpeg`, Safari's engine for the browser tests
(`bun x playwright install webkit`), and `gh`, signed in, for the last step. A beginning looks like this:

```bash
node scripts/perf/try.mjs start pulled-smoothly --target drag.steps --by "who you are" \
  --why "Each step of a drag waits until the one before was answered (store.ts, pumpBatches), so only 6 a second arrive"
```

Anybody can do this, a person or an agent of any make. One idea at a time, one change at a time.

1. `node scripts/perf/try.mjs list`: what was tried on this computer, and what was learned. (It is kept in `.git/room-perf`, so a new
   clone begins with nothing.) Then choose something from `IDEAS.md`, or find
   something better by measuring.
2. `node scripts/perf/try.mjs start <name> --target <a name from metrics.mjs> --why "..."` makes a checkout and a branch, and
   writes down what is expected. The target can not be changed afterwards.
3. Make the change there and commit it.
4. `node scripts/perf/try.mjs check --quick`: what it touches, types, unit tests, and a first look at the target. When it is no
   better, change it or stop.
5. `node scripts/perf/try.mjs check`: the browser tests, six pairs of everything, and the same in another setting. About
   two hours on a quiet Mac: run it in the background. What was shown for a commit is not done again.
   When it said no, the same commit is not measured again either: change something. After NOT SURE (a busy Mac, a run
   that failed) it may be. Every time it was measured is listed in the proposal.
6. `node scripts/perf/try.mjs propose` pushes the branch to `origin` and opens a pull request there, with the proof in it. When
   somebody has to look at something it is a draft. (If this repository is not yours, let `origin` be a fork of your own, and offer
   it from there.) Without a remote the proposal is a file, and the command says where. **Do not merge it.**
7. Or `node scripts/perf/try.mjs drop --why "..."`. That is a result too: say what was learned, for the next one.

It is judged by the scripts of the commit it began from. A change can not touch `scripts/perf`, and tests that were there
may only be changed when somebody looks at it. Do not make a number better in a way the two people would not notice, or
would mind. If you find such a way, that is a hole in the evals: write it down under "Evals that are missing".

## What is measured

Two people in real Chromes, with a real room between them and a line as slow as one between two countries.

- **open, update**: how long until a painted room can be seen, and what is downloaded until nothing more comes: the first
  time, every time after that, and after an update of the app
- **look**: pictures by day and by night, and how sharp they are
- **work**: how hard the page works while nobody does anything, with a record turning, and while looking about
- **drag**: one pulls a note along, until the paper moves on the screen of the other; and how
  smoothly it goes there when it is pulled for a while
- **memory**: what the page holds on to, on the graphics chip (by its size on paper) and of its own
- **table**: sitting down together and what that costs, on the worse of the two screens
- **mend**: the line drops, or goes silent for one of them, or the room starts again. How long until everything has got
  through, and is all of it as it was left, for somebody who comes in later too?

Every number is explained in `metrics.mjs`, with how much it has to change before it matters.

## Comparing

Target, set, parts and pairs are written to `plan.json` before anything is measured. Both sides are built from their
source, and measured in turns with the scripts of the checkout `compare.mjs` is started from. Start it from one that the
change has not touched: a change must not bring its own ruler.

- **KEEP**: the target is better, surely and by enough; everything that has to be kept was shown to be; nothing else is worse
- **LOOK AGAIN**: the target is better, but something else is worse or the room looks different. Somebody has to look
- **NOT KEPT**: the target is not surely better
- **NOT SURE**: too little is known: few pairs, only some parts, runs that failed, a busy Mac. What is not known never
  counts in favour of a change
- **NO**: it breaks something, loses something, or gives up smoothness or sharpness

After a KEEP, measure once more with `--set held`: another screen, other hours, a fuller wall, a slower computer and a
worse line. Never work toward that one. When many changes were tried for one number, compare the last one again from the
beginning: the best of many tries is partly luck.

## What it can not tell

- A part that fails is tried once more. Every time is listed with how things stood, and a change it happens to more often is
  not kept.
- The graphics chip is shared with everything else on this Mac. Two people in the room need most of it. When it is busy,
  runs wait, and a part during which others had more than a fifth of it is measured again. Measure while no other tests are running.
- Not measured: whether memory grows with time, the work of the graphics chip and of the thread that cuts people out, the battery,
  sound, and a call over a bad line (the call does not go through the slow line made here).
- Both people have the same line here. In a room that lives at the home of one of them, only the other is far away.
- The line speaks HTTP/1.1 and never loses packets. A real one does lose some, and may go through Tailscale.
- The record turns without music. The people are photographs that sway.
- Nobody is sent back to their window for being slow. Both people share one chip here, and would be for that alone.
- It is one Mac. A slower computer is another matter.
