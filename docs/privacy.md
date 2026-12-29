# Who learns what

The room itself reports to nobody: it counts nothing, sends no statistics and does not look for updates. The call goes
straight from one of your devices to the other, or through your own relay when they cannot reach each other, and is
encrypted all the way. Nothing of it is kept, except the few seconds of a [kavad](using.md#things-to-do-in-it) when one of you
makes one.

## What keeps it to the two of you

The pair of private links: without one, the room, its activities, its connection and its music all answer "This is a
private place." Whoever has one is that person, to the room and to the other one, and can do all that person can. A room at
home has a second layer in front of that, because only devices your [Tailscale](tailscale.md) lets in can knock at all. A room on
a rented server has not: anybody on the internet can knock, and the links are all there is. Whoever knocks without one learns
that there is a closed door here, its icon, and from `/healthz` that it is up and which build it is.

- Did somebody see one? [Make a new one](keeping.md#a-new-key), and the old one opens nothing any more.
- Where yours can still be seen, on your own devices: [As an app of its own](using.md#as-an-app-of-its-own).
- A [copy of the room](keeping.md#copies) holds both links, and an old one the links of that time.

## Who else

| who | when | what they learn | without them |
| --- | --- | --- | --- |
| whoever has the computer it runs on (one of you, and with a rented server the company it is rented from) | always | what is in `data/`, as it is: notes, photos, both private links, and the API key for the helper if there is one. And the room's log, which has a line with name and time whenever one of you comes or goes | |
| Cloudflare (`stun.cloudflare.com`) | for a room at home, when the two of you meet in it | the internet address of each device, and that it is looking for its way. No sound and no picture | [`STUN_URLS=`](keeping.md#settings) with nothing behind it: then the call always goes through your own relay. A room on a rented server asks its own relay, and nobody else |
| OpenStreetMap | while a map is on the wall, and when you look for a place | [the part you look at, your internet address and the address of the room; the name you typed](using.md#things-to-do-in-it) | no map, or [another server](keeping.md#settings) |
| YouTube, which is Google | while a film is on the wall | what every YouTube player on a web page tells it: which film, the internet address of each of your devices, and the address of the room | no films, or [a window](using.md#things-to-do-in-it) instead |
| Anthropic | once when one of you puts in [an API key](asking.md#getting-a-helper), and from then on whenever one of you asks for something in words | [what is sent](asking.md#what-is-sent-and-to-whom), whose key it is, and the internet address of the computer the room is on, not yours | no key |
| Apple | when one of you looks for a song that is not in the library | [the words, the country, and the address of the Mac](records.md#songs-that-are-not-in-the-library), not yours | |
| Google, Microsoft or Samsung | when you keep the room as an app from their browser | [the room's address and its name](using.md#as-an-app-of-its-own), not your key | use it in the browser, or as an app from Safari |
| Tailscale | for a room at home | your devices and their addresses, as it brings them together; what goes between them is encrypted | a room on a rented server |
| anybody who looks | as soon as there is an https address | that a computer of this name exists, since certificates are written in public lists | give it a name that says nothing |
