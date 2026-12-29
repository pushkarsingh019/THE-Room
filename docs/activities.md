# Making an activity

An activity is a folder with a `manifest.json` and an `index.html`. Its name is in small letters, digits and hyphens: `dice`, and
not `Dice`. Put it in `data/activities/` and it shows up in the drawer the next time the room is opened; the room does not need to
be deployed again. That is `~/.local/share/room/data/activities/` on a Mac and `.devdata/activities/` after `bun run dev`. On Linux
`docker compose cp dice room:/data/activities/` brings it in.

```json
{ "name": "Dice", "icon": "🎲", "w": 300, "h": 300, "single": true }
```

```html
<link rel="stylesheet" href="/kit/kit.css" />
<button id="roll">roll</button>
<script type="module">
  import { joinRoom } from "/kit/kit.js";
  const room = await joinRoom();
  room.onChange((state) => (roll.textContent = state.value ?? "roll"));
  roll.onclick = () => room.set({ value: 1 + Math.floor(Math.random() * 6) });
</script>
```

`room.state` is shared between the two of you and kept by the room, up to 1 MB of it. For things that come and go (a
stroke, a card on the table), use one key each, starting with `e:` or `u:`; setting such a key to `null` takes it away.

An activity runs shut in its own frame: it can fetch its own files, but it cannot reach the room or your call, and it can load
things from the internet only from the addresses its manifest lists under `net` (see `src/activities/video/manifest.json`). That
does not stop one that means harm: a page can still send out what it has been given, by way of a call connection, and Chrome
ignores the rule that is meant to forbid it. It has been given its own state, your two names and colours, and the time zone each
of you was last in. So only add an activity you wrote or trust. `allow` in the manifest can ask for `autoplay`, `fullscreen`,
`encrypted-media` and `picture-in-picture`. Nothing can ask for the camera, the microphone, the screen or where you are.

An activity built into the room (a folder in `src/activities`) has a `main.ts` or a `main.tsx`; anything in a `static`
folder beside it is copied as it is.
