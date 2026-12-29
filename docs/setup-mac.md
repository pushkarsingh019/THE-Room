# A room on a Mac at home

The Mac is the room's home. It has to be on, awake and logged in whenever one of you wants to come in. Everything works
here, the record player too. Only devices that the two of you let in can knock at its door.

## Before

- A Mac with macOS 13 or newer. (The record player wants macOS 26 and Apple's own chip.)
- [Tailscale](tailscale.md), signed in, with https switched on. Do that page first: it is a few clicks, and they are not in
  the terminal.
- [Bun](https://bun.sh), 1.3.14 or newer: the room is built with it, and runs on it.
- coturn, with [Homebrew](https://brew.sh): `brew install coturn`. It carries the call when your two devices cannot reach each
  other directly, which between two homes is often so. Only install it: the room starts one of its own. If the Mac's firewall
  is on, allow `turnserver` when macOS asks. (If Homebrew is new here, paste the lines that it shows at its end as well, or `brew` is
  not found. For an older Mac, or one with an Intel chip, it has no finished coturn and builds one, which takes long and may fail.
  The room runs without it too, but then some calls find no way.)

## The room

Get the code (the green button Code on the project's page, then Download ZIP; or `git clone --depth 1` and the address of that
page), and put the folder where it can stay: updates and your keys go through it. Open the Terminal, type `cd` and a space, drag the
folder onto its window, press return, and then:

```sh
bash scripts/deploy.sh
```

If something is missing it says what, and has touched nothing. (Without coturn alone it goes on, and says so.) The first time it
fetches about 430 MB of what the room is built from, and its address may take a minute to get a certificate.

At the end it shows a link. Open it on a device that is [signed in to your Tailscale](tailscale.md#on-your-own-other-devices), and
type your two names, your own first. (Whoever does this is the first of the two, and the record player is taken to be theirs.) You
get two keys. "Go in" uses yours. The other one is theirs, and opens nothing until you have let them in, which comes next.
`bash scripts/deploy.sh links` shows both keys again.

## The other person

They need Tailscale as well, and you have to [let them reach this Mac](tailscale.md#letting-the-other-person-in): there is a message
there that you can send them with their key. Every other device of theirs or yours needs Tailscale and the same key once; "my key" in
the drawer shows it as a QR code for a phone.

## Did it work?

`bash scripts/deploy.sh status` says "running" twice and "over Tailscale: ok". Then both
[turn the camera on](using.md#the-first-evening), each at home. Do it once more with `?relay` at the end of the address, both of
you: now the call has to go through the Mac. That is the way it will take from a hotel or an office one day, so it is good to know
that it works. If it does not, look whether the relay is running, and whether the other one may reach port 3478 (TCP and UDP).

## Keeping the Mac awake

- The display may go off, the Mac may not sleep: Apple menu, System Settings, Energy, and there "Prevent automatic sleeping when the
  display is off" (on a laptop: Battery, Options, "Prevent automatic sleeping on power adapter when the display is off"). Leave a
  laptop plugged in, with its lid open.
- The room starts when you log in to the Mac, and starts again by itself if it stops. After a restart, also one that an update
  of macOS makes by night, it is away until you log in.

## What stands where

- The release, settings and data live in `~/.local/share/room/` (`config.env`, `data/`). Logs are in `~/Library/Logs/room/`.
- Two background services run it: `com.pushkar.room` (the room) and `com.pushkar.room-relay` (carries the call through the Mac
  when your two devices cannot reach each other directly). They are named after the one who wrote the room; they are yours.
- It takes the ports 8445 and 8446 of the Mac's Tailscale name, 3478 for the relay, and 4477 and 4478 on the Mac itself, or the
  next free ones a hundred further on. Nothing else is touched.

Next: [the record player](records.md) · [the helper](asking.md) · [updates, copies, settings, and taking it away again](keeping.md)
