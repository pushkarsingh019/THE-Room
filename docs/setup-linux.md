# A room on a Linux computer at home

Any computer that stays on will do, a small one too, if its system is a 64-bit one (`getconf LONG_BIT` says 64). The two
of you reach it over [Tailscale](tailscale.md), so only devices that you let in can knock at its door, and nothing has to be opened
in your router. (Everything works here but the [record player](records.md), which needs a Mac.)

## Before

- [Docker Engine](https://docs.docker.com/engine/install/), or by Docker's own script:
  `curl -fsSL https://get.docker.com | sudo sh`. (Nobody has tried the room with Docker Desktop, or with Docker without root.)
- [Tailscale](tailscale.md), signed in, with https switched on. Do that page first: most of it is a few clicks in a browser.
- About 5 GB of disk, and 1 GB of memory.

## The room

Get the code (`git clone --depth 1` and the address of the project's page), go into its folder (`cd` and its name), and:

```sh
bash scripts/deploy.sh tailscale
```

If something is missing it says what, and has touched nothing. (When it says that this account may not use Docker, put `sudo` in
front, now and always.) It builds the room, starts it, and gives it its address, which may take a minute the first time.

At the end it shows a link. Open it on a device that is [signed in to your Tailscale](tailscale.md#on-your-own-other-devices), and
type your two names, your own first. You get two keys. "Go in" uses yours. The other one is theirs, and opens nothing until you
have let them in, which comes next. `bash scripts/deploy.sh links` shows both keys again.

## The other person

They need Tailscale as well, and you have to [let them reach this computer](tailscale.md#letting-the-other-person-in): there is a
message there that you can send them with their key. Every other device of theirs or yours needs Tailscale and the same key once;
"my key" in the drawer shows it as a QR code for a phone.

## Did it work?

`bash scripts/deploy.sh status` says "yes" four times. Then both [turn the camera on](using.md#the-first-evening), each at home. Do
it once more with `?relay` at the end of the address, both of you: now the call has to go through this computer, as it will from a
hotel or an office one day. If that does not work, look whether your Tailscale rules let the other one reach port 3478, TCP and UDP.

## What stands where

- What you make in it is in a volume of Docker's, `room_data`; the settings are in the file `.env` beside the code. Keep the folder
  with the code: updates and settings go through it.
- It takes the ports 8445 and 8446 of the computer's Tailscale name, 3478 for the relay, and 4477 and 4478 on the computer itself.
- After a restart everything comes back by itself, before anybody logs in.

Next: [the helper](asking.md) · [updates, copies, settings, and taking it away again](keeping.md)
