import { get, subscribe } from "../store";

/** The address of one of the rendered pictures in wall/pictures/, by its name without the ending. */
export const pic = (name: string) => `/wall/${name}.webp?v=${get().build ?? ""}`;

/** For an <img> whose picture did not come (the line was gone for a moment): it is asked for again, a few times. */
export function again(e: { currentTarget: HTMLImageElement }) {
  const img = e.currentTarget;
  const n = Number(img.dataset.again ?? 0) + 1;
  if (n > 6) return;
  img.dataset.again = String(n);
  const from = img.src.replace(/&again=.*/, "");
  setTimeout(() => (img.src = `${from}&again=${n}`), 1000 * 2 ** n);
}

// The pictures that the stylesheet names are asked for once, and what did not come then would stay away. So when the room
// is there, one of them is asked for by itself; if it comes only at a later try, the stylesheet is read once more, and the
// others are fetched with it.
const stop = subscribe(() => {
  if (!get().build || !get().lit) return;
  stop();
  const ask = (n: number) => {
    const probe = new Image();
    probe.onload = () => {
      const link = n && document.querySelector<HTMLLinkElement>('link[rel="stylesheet"][href*="app.css"]');
      if (!link) return;
      const anew = link.cloneNode() as HTMLLinkElement;
      anew.href = `${link.href}&again=${n}`;
      anew.onload = () => link.remove();
      link.after(anew);
    };
    probe.onerror = () => n < 8 && setTimeout(ask, 2000 * 2 ** n, n + 1);
    probe.src = pic("window/frame") + (n ? `&again=${n}` : "");
  };
  ask(0);
});
