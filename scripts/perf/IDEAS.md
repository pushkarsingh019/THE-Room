# What could make it faster

A list to take from, in the order it seemed worth doing on 2026-12-23. Nothing here is proven: gains are guesses from the
code and from single runs. See what was tried since with `node scripts/perf/try.mjs list`.

| idea | where | target | guess |
|---|---|---|---|
| After an update only what changed is downloaded: a mark for each file, and not one for all of them | `scripts/build.ts`, `src/server/room.ts` (`immutable`) | `update.kb` | 3.2 MB to well under 1 MB |
| The room's files are asked for while the page still connects, all at once | `src/client/main.tsx`, `lifelike/Backdrop.tsx`, `lifelike/run.ts` | `open.first.ms` | 240 to 360 ms |
| Where a thing is while it is pulled goes out at once, and only where it is let go is kept for good. Now each step waits until the one before was answered | `src/client/store.ts` (`pumpBatches`) | `drag.steps` | 6 to 25 a second |
| With a record turning, only what turns is worked out again | `lifelike/run.ts`, `lifelike/paint.ts` | `work.record.ms` | 82 to 25 ms/s |
| Pictures of one or two channels are kept as that, and not as four | `lifelike/gl/room.ts` (relief, `wallPast`, `tablePast`) | `memory.chip.mb` | 13 MB |
| Each sun's map is made only while that sun shines, and let go after | `lifelike/pieces/draw.ts` | `memory.chip.mb` | up to 32 MB |
| Back sooner after the line dropped, without knocking all the time. | `src/client/store.ts` | `mend.back.ms` | 1.9 s to 1 s |
| Each device cuts out only its own person and sends them cut out, colour and outline in one picture | `lifelike/Seats.tsx`, `cut/`, `call.ts` | `table.ms` | half the cutting. Needs the last two evals below first |

## Evals that are missing

An idea that needs one of these waits until it is there. A new eval is a change of its own, never together with what it is
to measure, and the owner looks at it.

1. Memory over a long evening: does it grow, after sitting down and getting up twenty times?
2. What is downloaded after a change to the styles, to a picture, or only to the server (`update` changes one line of code)
3. The time a frame takes the graphics chip, and how soon the room is sharp again after a slow moment
4. From the camera of one to the screen of the other, over a line that loses packets
5. How good the outline of a person is, on moving people
