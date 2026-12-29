// Recognising YouTube links, and the arithmetic that keeps two players in step.

export interface YouTubeLink {
  id: string;
  start: number; // seconds
}

const ID = /^[A-Za-z0-9_-]{11}$/;

function seconds(t: string | null): number {
  if (!t) return 0;
  if (/^\d+$/.test(t)) return parseInt(t, 10);
  const m = t.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  if (!m || !m[0]) return 0;
  return (+(m[1] ?? 0)) * 3600 + (+(m[2] ?? 0)) * 60 + +(m[3] ?? 0);
}

/** Returns the video a piece of pasted text points at, or null if it is not a YouTube link. */
export function parseYouTube(text: string): YouTubeLink | null {
  const s = text.trim();
  if (!s || /\s/.test(s)) return null;
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^(www|m|music)\./, "").toLowerCase();
  let id: string | null = null;
  if (host === "youtu.be") id = u.pathname.split("/")[1] ?? null;
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    const parts = u.pathname.split("/").filter(Boolean);
    if (parts[0] === "watch") id = u.searchParams.get("v");
    else if (["embed", "shorts", "live", "v"].includes(parts[0] ?? "")) id = parts[1] ?? null;
  }
  if (!id || !ID.test(id)) return null;
  return { id, start: seconds(u.searchParams.get("t") ?? u.searchParams.get("start")) };
}

/** What both players agree on. `at` is the shared clock time at which `pos` was true. */
export interface Playback {
  videoId: string | null;
  playing: boolean;
  pos: number;
  at: number;
}

/** Where the video should be right now. */
export function expectedPos(p: Pick<Playback, "playing" | "pos" | "at">, now: number): number {
  return p.playing ? Math.max(0, p.pos + (now - p.at) / 1000) : p.pos;
}

/** Whether a player has drifted far enough from the shared position to need a nudge. */
export function drifted(actual: number, p: Pick<Playback, "playing" | "pos" | "at">, now: number, tolerance = 1.2): boolean {
  return Math.abs(actual - expectedPos(p, now)) > tolerance;
}

export type Pasted = { kind: "video"; link: YouTubeLink } | { kind: "note"; text: string } | { kind: "nothing" };

/** Decide what pasted text becomes in the room. */
export function classifyPaste(text: string): Pasted {
  const t = text.trim();
  if (!t) return { kind: "nothing" };
  const link = parseYouTube(t);
  if (link) return { kind: "video", link };
  return { kind: "note", text: t };
}
