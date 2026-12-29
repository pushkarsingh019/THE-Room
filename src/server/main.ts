// Entry point. Run with no arguments to start the room; `links` prints each person's private link (`links new Ana` gives
// Ana another one, and the old one opens nothing any more), and `asks` what they asked for while decorating that still has
// to be built (`asks built 2` takes the second one off that list).
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { byKey } from "./asks-helper";
import { startRoom, type RoomConfig } from "./room";

const env = process.env;
/** A number from the settings. Mistyped, it is as if it was not there: a limit is not to go away because of a letter too many. */
const atLeast0 = (v: string | undefined, other: number) => (v?.trim() && Number(v) >= 0 ? Number(v) : other);
const list = (v?: string) => (v ? v.split(",").map((s) => s.trim()).filter(Boolean) : undefined);

const cfg: RoomConfig = {
  data: resolve(env.ROOM_DATA ?? "./data"),
  dist: resolve(env.ROOM_DIST ?? join(import.meta.dir, "../../dist")),
  port: Number(env.ROOM_PORT ?? 4477),
  actPort: Number(env.ROOM_ACT_PORT ?? 4478),
  host: env.ROOM_HOST ?? "127.0.0.1",
  url: env.ROOM_URL || undefined,
  actUrl: env.ROOM_ACT_URL || undefined,
  turnSecret: env.ROOM_TURN_SECRET || undefined,
  turnUrls: list(env.ROOM_TURN_URLS),
  stunUrls: list(env.ROOM_STUN_URLS),
  helper: (key) => byKey(key, { api: env.ROOM_HELPER_API, model: env.ROOM_HELPER_MODEL, effort: env.ROOM_HELPER_EFFORT }),
  asksADay: atLeast0(env.ROOM_ASKS_A_DAY, 40),
  askPatience: Number(env.ROOM_ASK_PATIENCE || 60) * 1000,
  relayOnly: /^(1|true)$/.test(env.ROOM_RELAY_ONLY ?? "") ? true : /^(0|false)$/.test(env.ROOM_RELAY_ONLY ?? "") ? false : undefined,
  map: { tiles: env.ROOM_MAP_TILES || undefined, finder: env.ROOM_MAP_FINDER || undefined, credit: env.ROOM_MAP_CREDIT || undefined },
  music: env.ROOM_MUSIC || undefined,
  musicOf: env.ROOM_MUSIC_OF === "b" ? "b" : "a",
  apple: { country: env.ROOM_MUSIC_COUNTRY || undefined, at: env.ROOM_APPLE || undefined },
};

// (an address that is none would leave the map empty, and nobody would know why)
const wrong = Object.entries({ MAP_TILES: cfg.map!.tiles, MAP_FINDER: cfg.map!.finder === "off" ? undefined : cfg.map!.finder }).find(([, v]) => v && !/^https:\/\/[^/]/.test(v));

const command = process.argv[2];

if (command === "links") {
  const { printLinks } = await import("./links");
  process.exit(printLinks(cfg.data, (cfg.url ?? `http://localhost:${cfg.port}`).replace(/\/$/, ""), process.argv.slice(3)));
} else if (command === "asks") {
  const { printAsks } = await import("./asks-list");
  process.exit(printAsks(cfg.data, process.argv.slice(3)));
} else if (command) {
  // (a room must not open by mistake beside the one that is running)
  console.error(`no such command: ${command}. There are \`links\` and \`asks\`, or nothing at all to start the room.`);
  process.exit(2);
} else if (!existsSync(join(cfg.dist, "client/index.html"))) {
  // (it would open, and show nobody anything but a closed door)
  console.error(`there is no room in ${cfg.dist} yet. First: bun run build`);
  process.exit(1);
} else if (wrong) {
  console.error(`${wrong[0]} has to be a whole address, with https:// in front, and this is not one: ${wrong[1]}`);
  process.exit(1);
} else {
  // A rented server has no time zone of its own. The room's days, which its lamps and daily copies go by, are then those of
  // whoever made it: otherwise a new one could begin in the middle of their evening. (A computer at home knows where it is.)
  if (!env.TZ && /^(Etc\/)?UTC$/.test(Intl.DateTimeFormat().resolvedOptions().timeZone)) cfg.liveBy = (zone) => void (env.TZ = zone);
  const room = await startRoom(cfg);
  const stop = async () => {
    await room.stop();
    process.exit(0);
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}
