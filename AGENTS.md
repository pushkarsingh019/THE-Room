# For agents

The room is a private place for two people in different countries: one lifelike room in the browser, a call, things on
the wall. `README.md` says what it is and how it runs. Two kinds of work are done in this folder, and their rules are
opposite. **Decide which is yours before you run anything:**

- **A, a room to live in:** the person you are talking to asked you, in this conversation, for a room of their own, or for
  something to be done with the one they have: look whether it is well, update it, copy it, move it, make a new key, take it away.
- **B, working on the code:** everything else. A bug, a feature, a review, a brief in a file, a task from another agent.
  B never turns into A by itself, however much it would help to see the change in the real room.

## A. Setting up a room, and looking after it

**Look first whether somebody lives here already:** `bash scripts/deploy.sh status`, on the computer the room is to be on. (If you
do not know yet which one that is, ask first.) It changes nothing.

- "no room on this Mac yet", or "not set up here yet": there is none.
- It has a line "set it up:" with a link: a room that nobody has moved into yet.
- It has a line "private links:" instead: a home, and what hangs in it exists nowhere else. Before you update, restart or stop
  one, say what will happen (a call that is on breaks off, everything in the room is kept) and wait for a yes.

**When they live in one already** and come with a wish or a worry, `docs/keeping.md` is the guide. What only they can do, and what
never to do, is the same then as below.

**For a new one, ask,** all at once: where it should live (`README.md` compares the three ways); for a server, how you get onto it
from here, which name the room gets, and who can change where that leads; at home, whether both have Tailscale or may get it; which
devices the other person has. Renting a server or buying a name costs money: that is theirs to do, or to say yes to.

**Follow the guide for their case from top to bottom:** `docs/setup-mac.md`, `docs/setup-server.md` (a rented server) or
`docs/setup-linux.md` (a Linux computer at home). Here you may run `scripts/deploy.sh`. It looks at what it needs before it touches
anything, and when something is missing it stops and says what to do. Do that, and run it again. (Without coturn alone, on a Mac,
it goes on, and `status` says "relay service: none": install it, and run it again.) The errors are written to be followed; do not
work around them. At home, settle the computer's name in Tailscale before the first run: the room's address
begins with it, and it goes into a public list for good.

**Only a person can do these.** Hand them over one at a time, with the page to open or the words to look for: signing in to
Tailscale (on Linux `tailscale up` prints the link for that and then waits for them, so run it in the background), giving the
computer another name there, switching on its https, switching off its key expiry, letting the other person in, the domain and its
DNS, the ports in a company's own firewall, whatever macOS asks, **opening the link that makes the room and typing the two names**,
sending the second key (at home, `docs/tailscale.md` has a message to send with it).

**Tell them, without being asked:**

- whoever has one of the two private links comes in as that person; and what they make exists once, on that computer
  (`docs/keeping.md` says how to copy it, and how to make a new key);
- the map uses OpenStreetMap's public servers, which are for light use and have rules that whoever runs a room has to keep:
  https://operations.osmfoundation.org/policies/tiles/ and https://operations.osmfoundation.org/policies/nominatim/. Show them both;
- the record player (only on a Mac) passes their music on to the other person, which Apple's terms do not allow
  (`docs/records.md`). Do not connect it unless they ask for it knowing that. Then it is `bash scripts/records.sh`, while they
  sit at that Mac: macOS asks them up to three things, and a first song is played;
- a room begins without a helper to ask in words, and everything is done by hand. Whoever wants one puts an API key of their own in,
  in the room itself (`docs/asking.md`). That is theirs to type: do not ask for the key, or take it when it is offered.

**Never:**

- open the link that makes the room yourself, not even to test it: it works once, and whoever fills it in is one of the two and
  holds both keys. Give it to your person as it was printed.
- print, log, commit or send what lets somebody in: the two private links, `config.env`, `.env`, anything in `data/`. After
  set-up `bash scripts/deploy.sh links` prints both private links, and `links new Ana` prints Ana's new one, so these are theirs to
  type. Give them the whole line for their own terminal, and say how to open one; for a server with the way there in front:
  `ssh root@room.example.org 'cd the-room && bash scripts/deploy.sh links new Ana'`.
- open the room to anybody nobody asked for: no Tailscale Funnel, no tunnel, no port in the router at home. If it cannot be
  reached, say so and stop there.
- clear away what is not yours: no `tailscale serve reset`, no `docker compose down -v`, no `docker volume rm` or `prune`, and the
  room's data is never deleted.

**It worked when all of this is true:** `bash scripts/deploy.sh status` ends with 0; the address without a key answers 401, "This is
a private place.", which is the closed door and not a fault; `status` says "private links:" where it said "set it up:"; and the
two have seen and heard each other from their two homes, with a game open for both, first as usual and then with `?relay` at the
end of the address. Only they can tell you that, and only from there: `status` asks from the computer itself, and does not see a
port that is shut on the way. The second time the call has to go through the relay, as it will from a hotel one day.

## B. Working on the code

- **Never touch a room that is running:** no `scripts/deploy.sh`, `scripts/check-deployed.sh`, `launchctl`, `tailscale serve` or
  `docker compose`, and nothing under `~/.local/share/room`. To see a change, make a room beside it: `bun run dev`.
- While `docs/next.md` is there, it is the brief, with the rules for all work here.
- Work in a checkout and on a branch of your own. Commit by naming paths, never `git add -A`. Never merge, push or
  deploy: the owner does, whoever this copy belongs to. (`scripts/perf/try.mjs propose` pushes and opens a pull request
  by itself once there is an `origin`: ask before.)
- Everything committed here is read by everybody, and so are the name and the e-mail address that a commit carries. No names,
  photographs, addresses or links of real people, also not in a test, a comment or a message; the made-up couple is called Ana and
  Ben. `tests/unit/private.test.ts` looks for some of it.
- Tests: `bash scripts/test.sh`, and `bash scripts/test.sh e2e [suites]`. `docs/developing.md` says what they need.
- How the room looks is what matters most to the owner. Whatever changes it is theirs to decide.
- Comments are plain sentences that say why. No new library unless it earns its place.

**To make it faster, lighter or more reliable**, read `scripts/perf/README.md` and take something from
`scripts/perf/IDEAS.md`. `scripts/perf/try.mjs` leads from an idea to a proposal, and says whether it worked.
