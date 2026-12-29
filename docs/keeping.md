# Looking after it

Every `bash scripts/…` here is typed in the folder with the code, on a Mac as well.

| | on a Mac | on Linux (Docker), in the folder with the code |
| --- | --- | --- |
| what you two made | `~/.local/share/room/data/` | the volume `room_data` |
| settings | `~/.local/share/room/config.env` | `.env` |
| is it well? | `bash scripts/deploy.sh status` | the same |
| your two keys | `bash scripts/deploy.sh links` | the same |
| the log | `~/Library/Logs/room/room.log` | `docker compose logs room` |
| stop it | `launchctl bootout gui/$(id -u)/com.pushkar.room` | `docker compose stop room` |
| start it again | `launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.pushkar.room.plist` | `docker compose start room` |

## Copies

The room copies its database into `data/backups/` once a day, in the hour after midnight (or when it starts, if it was off then),
and keeps the last 14 copies. So each of them is the room as the evening before left it: the one with today's date is yesterday
evening. (On Linux it is midnight where the one of you lives who made the room.) When the room is started again during the day, by
an update for example, what is there by then goes into `last-start.db`. Pictures are not in those copies. One that the room does not
know is cleared away once it was sent more than 30 days ago, so each of these copies can be put back without losing any. What
someone erased is gone from the copies as well.

All of that lies on one disk. On a Mac, Time Machine takes it along if it is switched on (and goes on having what you erase here).
Otherwise copy everything somewhere else now and then: stop the room (the table above says how), copy it into a new folder, start the
room, and take the folder to another disk. It holds your notes, your photos, both private links and [the helper's key](asking.md), if
there is one, so put it where you would put those.

```sh
# on a Mac
cp -R ~/.local/share/room/data ~/room-$(date +%F-%H%M)
# on Linux
docker compose cp room:/data ~/room-$(date +%F-%H%M)
```

(Where Docker wants `sudo`, the copy belongs to root, and nobody else can read the helper's key in it.
`sudo chown -R "$USER" ~/room-2026-12-24-2130` makes it yours, and then all of it comes along.)

From a rented server it comes home with this, in a terminal on your own computer:
`scp -r root@room.example.org:room-2026-12-24-2130 .`

**To put a day back:** look which ones there are, stop the room, bring in the one you want, and start the room. What was there is
kept beside it, in a folder of its own (`before-…`), but without its pictures: those that came after that day stay until they are 30
days old, so do not wait longer than that to change your mind. Nothing is ever erased in that folder. Take it away once you are sure.

```sh
# on a Mac
ls ~/.local/share/room/data/backups
cd ~/.local/share/room/data && cp backups/room-2026-12-24.db back.db && now=before-$(date +%s) && mkdir $now && mv room.db* $now/ && mv back.db room.db
# on Linux
docker compose exec room ls /data/backups
docker compose run --rm --no-deps -T --entrypoint sh room -c \
  'cd /data && cp backups/room-2026-12-24.db back.db && now=before-$(date +%s) && mkdir $now && mv room.db* $now/ && mv back.db room.db' </dev/null
```

An older day brings the two private links of that day back with it. If you have made a new one since, make another one afterwards.
The helper's key stays as it is now.

**To put a whole copy back,** also on another computer: put a room there first, [as for a new one](../README.md#your-own-room),
but do not open the link that it shows. Stop it, bring the copy in, and start it.

```sh
# on a Mac
cd ~/.local/share/room/data && ls ~/room-2026-12-24-2130/room.db && now=before-$(date +%s) && mkdir $now && mv room.db* assets $now/ && cp -R ~/room-2026-12-24-2130/. .
# on Linux
docker compose run --rm --no-deps -T --user root -v ~/room-2026-12-24-2130:/copy:ro,z --entrypoint sh room -c \
  'ls /copy/room.db && cd /data && now=before-$(date +%s) && mkdir $now && mv room.db* assets $now/ && cp -R /copy/. . && chown -R bun:bun .' </dev/null
```

## Moving to another computer

A whole copy is all it takes, from a Mac to a server or the other way round: it is the same room there, with the same two keys. Get
the new one ready first. Then stop the old one, make the copy, and put it into the new one. After that:

- **Open your keys once more** on each device, since the address in front of them is new: `bash scripts/deploy.sh links` prints them.
- **Let the other person in there too,** at home: Tailscale shares [a computer](tailscale.md#letting-the-other-person-in), and not
  the room.
- **Bring your settings along.** What you changed in `config.env` or `.env` is not in the copy.
- **[Take the old one away](#taking-it-away-again).** It has the same two keys and comes back whenever that computer is switched on,
  and what one of you hangs up in there is missing in the new one.

## A new key

A link that you only cannot find needs no new key: `bash scripts/deploy.sh links` shows both again. When somebody else has seen one,
or a phone or a laptop that has been in the room is gone:

```sh
bash scripts/deploy.sh links new Ana
```

It prints Ana's new link. The old one opens nothing any more, and within ten seconds whoever is in the room by it is out; Ana's own
devices too, so the new one has to be opened once on each. An app that came from Safari has to be added again. (`links new both`
makes two. Take that when Ben's link was sent from the device that is gone: it can still be read there.)

## Updates

```sh
git pull
bash scripts/deploy.sh
```

(A copy of the code that came as a ZIP: take the new one, and on Linux bring your `.env` along.) A call that is on breaks off for
some seconds. Everything in the room is kept. If the new release does not come up, the one before it is put back by itself, and
the room as it was.

## Settings

Change them in the file above, then `bash scripts/deploy.sh` again.

| | |
| --- | --- |
| `ASKS_A_DAY`, `HELPER_MODEL`, `HELPER_EFFORT` | [the helper](asking.md#settings-and-the-list) (its key is put in in the room) |
| `STUN_URLS` | who tells your devices how they look from outside, so that they find a direct way to each other. With nothing behind the `=`, the call always goes through your own relay |
| `MAP_TILES`, `MAP_FINDER`, `MAP_CREDIT` | another server for the pictures of the map (its address from `https://` on, with `{z}`, `{x}` and `{y}` in it, and `{s}` if it has several), one for finding places that understands the same questions as Nominatim (`off` takes the search away), and what has to be written under the map then. Put quotes round whatever has a space or an `&` in it |
| `MUSIC_OF`, `MUSIC_COUNTRY` | [the record player](records.md), on a Mac |
| `HTTPS_PORT`, `HTTPS_ACT_PORT` | over Tailscale, or behind a web server of your own: other ports, if something else has these. (A room that gets its own certificate is always at 443 and 8443.) On a Mac also `ROOM_PORT`, `ROOM_ACT_PORT` and `TURN_PORT`; on Linux `RELAY_PORT`, the relay's |
| `TZ` | on Linux: where the room's day begins, such as `America/New_York`, if it should not be where the one lives who made it |

## When something is wrong

`bash scripts/deploy.sh status` looks at every part, and says what it can about one that does not answer.

| you see | it is |
| --- | --- |
| "This is a private place." | this browser has no key, or a new link was made for you since. Open your newest private link in this very browser |
| the browser's own error page | the computer it runs on is off or asleep, or (a Mac) nobody has logged in; or Tailscale is off on one side |
| "the room does not answer yet", "finding the room again…" | the same, or your own line. It comes back by itself |
| "no way through to … yet, so no faces and no voices" | neither way between your devices is open, not the direct one and not the relay. The relay is the one you can mend: does it run, and can the other one reach port 3478, TCP and UDP? `?relay` at the end of the address tries it alone. (Some hotels and offices let out nothing but web pages, and no call gets through there. A phone's own network helps.) |
| no question for the camera | the address does not begin with `https://`, or this browser was told no before |

## Taking it away again

```sh
# on a Mac
launchctl bootout gui/$(id -u)/com.pushkar.room
launchctl bootout gui/$(id -u)/com.pushkar.room-relay
rm ~/Library/LaunchAgents/com.pushkar.room.plist ~/Library/LaunchAgents/com.pushkar.room-relay.plist
# on Linux
docker compose down
# at home, on either (`status` says whether the room has other ports than these)
tailscale serve --https=8445 off
tailscale serve --https=8446 off
```

What you made in it is still there: in `~/.local/share/room/`, or in the volume `room_data`. **To have the room back,** run
`bash scripts/deploy.sh` in the same folder: it comes up as you left it, with the same two keys. Delete what you made
(`docker volume rm room_data`) only when both of you want it gone. The record player has
[its own way out](records.md#the-record-player).
In Tailscale the other person can still reach this computer: you can take that back on the page Machines, under Share.
