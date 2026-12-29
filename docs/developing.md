# How it is made, and working on it

## Working on it

Needs [Bun](https://bun.sh), on a Mac or on Linux.

```sh
bun install
bun run dev          # build and run on http://localhost:4577, data in .devdata/
bun run links        # the two private links of that room, once it has been set up
bun test tests/unit  # the room's rules and the server
bun run e2e          # real browsers: the light, the call and its devices, windows, films, records, making things together, a phone, Safari's engine
node tests/e2e/look.mjs   # not a test: saves pictures of the room at different hours into tests/e2e/shots/
```

The first time, `bun run dev` prints a setup link: open that one, the plain address is a closed door until then. It keeps out of
the way of a room that somebody lives in on the same computer, which has the ports 4477 and 4478. (Others for this one:
`ROOM_PORT=… ROOM_ACT_PORT=… bun run dev`, and then `ROOM_PORT=… bun run links`.)

`bash scripts/test.sh` runs the types and the unit tests several at a time, `bash scripts/test.sh e2e [suites]` the browser
tests. They were written on a Mac. The browser tests want Google Chrome, `node` 22 or later and
`bun x playwright install webkit`. The unit tests run on Linux as well; the few that are about a Mac's own programs leave
themselves out there. (An iPhone's photos are opened by `libheif-examples` and `libheif-plugin-libde265` then, which the
room's container has.)

The tests of the record player never touch the Music app, and make no sound: `music/pretend` is a made-up library with tones for
songs, built into the same program in place of Music. Building it needs Apple's command line tools and, like the record player
itself, macOS 26 or newer on Apple's own chip: elsewhere the browser suites `crate`, `records`, `records-rough` and `records-voices`
cannot run. (`ROOM_MUSIC` is the path of the program a room uses. Without it there are no records in the room, as on Linux; with one
where nothing lies yet, the crate is there and says so.)

The ways onto Linux can be tried whole in a virtual machine of their own, without a domain and without asking anybody for a
certificate: a made-up name such as `room.test` in its `/etc/hosts`, beside the machine's own address, and
`ROOM_CERTIFICATE=tls internal` in `.env`. Caddy makes the certificate itself then, and while `scripts/deploy.sh` waits for it, the
machine is told to trust it:

```sh
sudo docker compose cp web:/data/caddy/pki/authorities/local/root.crt /usr/local/share/ca-certificates/room.crt
sudo update-ca-certificates
```

(On a computer that has a room already, let the machine pass none of its ports on to it. Lima does so unless it is told not to, and
the room of that computer finds its own ports taken the next time it starts.)

On a Mac where a room is deployed, the same tests can run against that release. They use a stand-in with empty data of its
own, and never touch the room or what is in it:

```sh
bash scripts/check-deployed.sh   # the browser tests against the deployed build, over the private address
```

- The connection for the call is made when the two of you meet in the room, and let go after four minutes in which
  nobody has had a camera, a microphone or a window on, so that a laptop left open in the room can go to sleep.
  (`?keep=5` in the address makes it five seconds, for checking.)

## How the room is made

The room was built and lit in Blender (`art/`), empty: what it is made of once, and then one picture for each light in it,
all in white. The browser mixes those live, each light at the colour and strength of that moment, adds the sun itself, and
lays the same light over the things on the wall (`src/client/lifelike/`). About 2 MB, and a little over 1 MB for a phone.

The furniture is not in those pictures. Each piece is a real shape that knows how it answers light from every side, so it
can stand anywhere and be turned, and still sits in the light of that spot, with its shadow under it. A lamp lights what
is round it wherever you put it. A piece is fetched when it is out: some 170 to 510 KB each.

Nothing is painted while nothing changes. The leaves outside move in the sunlight, and that is painted a dozen times a
second at most; while a record turns, only the record is painted; at night the room keeps still.

A browser without WebGL shows a plain wall with pictures of the furniture, and everything works there but the sofa and the kavad:
the two of you are seen in your windows. [art/README.md](../art/README.md) says how to change the room, or add a piece, and light
it again.

What hangs on the wall was modelled and photographed there as well: paper, brass pins and tape, the enamel stickers, each
window and its candle, the lamps, the frames, the chess board, what lies in the drawer (`src/client/wall/`, 1.2 MB in all, each
picture fetched when it is first seen). A note's colour is painted under a photograph of white paper, so it can be any
colour and any size, and an emoji is cut out of vinyl on the device that shows it.

What is outside is put together in the browser too (`lifelike/sky-picture.ts`): one lake photographed at ten hours of a day,
under a sky worked out from how air scatters light, with the sun and the moon where the room's own light comes from. Only
the hours around now are fetched, a few hundred kB; all of them together are 1.4 MB. It is painted again every two seconds
as the clouds go by (every five on a phone, once a minute for who asks for less motion), and not at all while the room is
out of sight.

## The kavad

Everything is made on the device whose button was pressed (`src/client/kavad/`); the other one waits a few seconds for it.

- **Filming** (`pose.ts`): both cameras are looked at for two seconds round the flash, the other person's as it arrives in
  the call, and each is cut out with the same cut-out that seats them on the sofa. The moment of the flash is kept sharp, and
  twenty small ones for the few seconds in which they move.
- **The room behind them** (`shoot.ts`): the room is painted once more, small, with what stands and hangs in it gathered
  closer, by the same painter that paints the big one. Nothing of the page round it is in the picture.
- **What is painted on it** (`facts.ts`, `art/`): only what is true of that minute. The number of notes and photos is on it,
  never what they say or show. The song that was on is written on it by name.
- **The box** (`scene.ts`, `wood.ts`): boards, brass and paint in WebGL, without a library, lit by the two skies from both
  sides and by a lamp inside, whose light falls through the pierced doors.
- **How it is kept** (`file.ts`): as one JPEG in the room's pictures, with the parts after the end of it. To anything that
  knows nothing of kavads, an earlier release of this room for one, it is an ordinary photo of the open box. It is put
  away, erased and copied as any photo is.

Kavads are made in Bassi, near Chittorgarh. In one of those the innermost place is that of the gods; there are none in
this one, and it does not pretend to be one of those.

## What is not built yet

A player for video files and direct links, and browsing the room's past days.
