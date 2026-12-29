// Under what the crate has: what Apple Music has besides, for the words that somebody is looking for.
import { useEffect, useState, type ReactNode } from "react";
import type { Crate, Sleeve } from "../../shared/music";

/** The room itself waits a little more, and asks Apple only for what somebody has stopped at. */
const PAUSE = 250;
/** It is not asked again by itself more often than this: Apple does not like that. */
const AGAIN = 20_000;

interface Found {
  q: string;
  state: Crate["state"];
  sleeves: Sleeve[];
}

/** null while nothing is looked for. What was found stays until there is something else. */
export function useFar(q: string): Found | null {
  const [found, setFound] = useState<Found>({ q: "", state: "looking", sleeves: [] });
  const looks = [...q].length > 1;
  useEffect(() => {
    if (!looks) return;
    const stop = new AbortController();
    let t: ReturnType<typeof setTimeout>;
    const load = async () => {
      const c: Crate | null = await fetch(`/api/music/far?q=${encodeURIComponent(q)}`, { signal: stop.signal })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
      if (stop.signal.aborted) return;
      const state = c?.state ?? "away";
      setFound({ q, state, sleeves: c?.sleeves ?? [] });
      // ("looking": this device has asked for something else meanwhile, or another one of the same person has)
      if (state !== "ready") t = setTimeout(() => void load(), state === "looking" ? 1000 : AGAIN);
    };
    t = setTimeout(() => void load(), PAUSE);
    return () => {
      stop.abort();
      clearTimeout(t);
    };
  }, [q, looks]);
  if (!looks) return null;
  return found.q === q ? found : { q, state: "looking", sleeves: [] };
}

const says = (state: Crate["state"], none: boolean) => {
  switch (state) {
    case "ready":
      return none ? "Nothing else in Apple Music is called that." : null;
    case "looking":
      return "Looking in Apple Music …";
    case "far":
      return "Songs from Apple Music cannot be put on just now. What is in the library can.";
    case "away":
      return "Apple Music cannot be looked through just now.";
    default:
      return null; // (the crate itself says what is wrong)
  }
};

export function FromApple({ found, stand }: { found: Found; stand: (s: Sleeve) => ReactNode }) {
  const { state, sleeves } = found;
  const words = says(state, !sleeves.length);
  return (
    <section className="far" aria-label="from Apple Music">
      {sleeves.length > 0 && (
        <>
          <h3>from Apple Music</h3>
          <ul className="crate">
            {sleeves.map(stand)}
            {Array.from({ length: (3 - (sleeves.length % 3)) % 3 }, (_, i) => (
              <li key={i} className="standing" aria-hidden="true">
                <span className="standing-name" />
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="hint only" role="status">
        {words}
      </p>
    </section>
  );
}

/** Apple lends its covers on the condition that it is said where the record can be had. */
export const AtApple = ({ page }: { page: string }) => (
  <a className="at-apple" href={page} target="_blank" rel="noreferrer">
    look at it in Apple Music
  </a>
);
