# The room

A small private place for two people: one shared room that both arrange, in the browser of your phones and laptops. It has a
video call with the two of you in it, typed bubbles for when one of you can't talk, notes, photos, stickers, chess, a board to
draw on, a map, pages to write on, YouTube to watch together, and a record player. It exists whether or not you are on a call,
and it never rings or notifies.

It is made for any two people. Each pair runs a private copy of their own.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/pictures/night.webp" />
  <img src="docs/pictures/day.webp" alt="A plaster wall with notes, photos and a heart pinned to it, a long oak table with 'Ana & Ben' cut into the wood, a sofa with two bright cushions, and a window for each of the two, with that person's own sky in it." />
</picture>

Each side of the room looks out on that person's own sky: it can be morning on one side of the wall and evening on the other.
With your cameras on (they are off in this picture) you sit on the sofa together, cut out of whatever is behind you and lit by
the room. What you hang up stays. [Everything it can do](docs/using.md)

## Look at it first

On a Mac or a Linux computer with [Bun](https://bun.sh), the program that the room runs on. Get the code: the green button Code
on this page, then Download ZIP (or `git clone --depth 1` and the address of this page). Open a new window of the Terminal, type
`cd` and a space, drag the folder onto that window, press return, and then:

```sh
bun install
bun run dev
```

It prints a link that ends in `/setup?k=…`. Open it, type two names, and you get two keys: one for you, and one that you can
open in another browser to be the other person as well. Without a key there is only a closed door, and that is as it should be.
`bun run links` prints the two keys again. Nobody but this computer can reach this one, and closing that window ends it.

## Your own room

It needs a computer that is always on, and an https address that you can both reach. There are three ways:

| | a Mac at home | a rented server | a Linux computer at home |
| --- | --- | --- | --- |
| **you need** | [Bun](https://bun.sh), coturn (for the call), and [Tailscale](https://tailscale.com), a private network | [Docker](https://docs.docker.com/engine/install/), and a domain name | Docker, and Tailscale |
| **the other person needs** | a browser, and Tailscale's app on each device | a browser | a browser, and Tailscale's app on each device |
| **what it costs** | nothing but the electricity | a few euros or dollars a month, and about 12 a year for the name (there are free ones) | nothing but the electricity |
| **who can knock at the door** | only devices you let in | anybody on the internet | only devices you let in |
| **what it cannot do** | the record player, on an older Mac | the record player | the record player |
| **step by step** | [setup-mac.md](docs/setup-mac.md) | [setup-server.md](docs/setup-server.md) | [setup-linux.md](docs/setup-linux.md) |

(The room itself cannot live on Windows: a small rented server is the way then. Coming in from Windows is like coming in from
anywhere else. It takes a browser of the last two or three years, on a computer or a phone.)

Each of them comes down to one command, which says what is missing and what to do about it, and can be run again at any time:

```sh
# on a Mac
bash scripts/deploy.sh
# on a server that this name leads to
bash scripts/deploy.sh room.example.org
# on a Linux computer at home
bash scripts/deploy.sh tailscale
```

When it is done it shows the link that makes the room. Open that, type your two names, and send the other person their key.

**With a coding agent:** open this folder with it, and say

> Set this room up for me and my partner. Read AGENTS.md first, and ask me what you need to know.

Signing in, and opening the link that makes the room, stay with you.

## Before you move in

- **The two private links are the only keys.** Whoever has one comes in as that person, so send the second one the way you
  would send a password. `bash scripts/deploy.sh links` shows both again. ([When somebody else saw one](docs/keeping.md#a-new-key))
- **What you make in it exists once,** on the computer it runs on. [Keep a copy.](docs/keeping.md#copies)
- **Some things ask somebody outside:** a map, a film, a song, a wish in words, and a call that looks for its way.
  [What each of them learns](docs/privacy.md)

More: [the record player](docs/records.md) · [asking for something in words](docs/asking.md) ·
[making an activity](docs/activities.md) · [how it is made, and working on it](docs/developing.md)

## Whose it is

This was made for two people who live in it. Take it, and make it yours. Only the newest version is looked after, as time allows.

The code and the pictures are under the [MIT licence](LICENSE): use it, change it, pass it on, and keep the notice. What others
made, and under which terms, is in [CREDITS.md](CREDITS.md). If you find a way into a room that should not be there, please
read [SECURITY.md](SECURITY.md).

Some of what a room does goes by the rules of those who provide it, and whoever runs the room answers for that:

- **The map** uses OpenStreetMap's own servers, which are run on donations and are for light use. Read their rules for
  [the pictures](https://operations.osmfoundation.org/policies/tiles/) and for
  [finding places](https://operations.osmfoundation.org/policies/nominatim/). [Other servers](docs/keeping.md#settings) can be named.
- **Films** play in YouTube's own player. By using it you agree to [YouTube's terms](https://www.youtube.com/t/terms); what it
  learns about you is in [Google's privacy policy](https://policies.google.com/privacy).
- **The record player** passes on what your Music app plays, live, to the other person, and keeps nothing.
  [Apple's terms](docs/records.md#whose-music-it-is) give you the music for yourself. It does nothing until you connect it.
- **The helper** you can ask in words is Claude, by [an API key of your own](docs/asking.md#getting-a-helper). There is none until
  one of you puts a key in, in the room.
