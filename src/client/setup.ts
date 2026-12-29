// The one-time page where a room is made for two people.

const COLORS = ["#ff4d8d", "#2d7ff9", "#16c172", "#c45cff", "#ffb000", "#6c4cf5"];
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function swatches(host: HTMLElement, name: string, chosen: number) {
  COLORS.forEach((c, i) => {
    const label = document.createElement("label");
    label.innerHTML = `<input type="radio" name="${name}" value="${c}" ${i === chosen ? "checked" : ""} aria-label="colour ${i + 1}"><span style="background:${c};color:${c}"></span>`;
    host.append(label);
  });
}
swatches($("a-colors"), "a-color", 0);
swatches($("b-colors"), "b-color", 1);

const key = new URLSearchParams(location.search).get("k") ?? "";
const picked = (name: string) => (document.querySelector(`input[name="${name}"]:checked`) as HTMLInputElement | null)?.value;

// the two names, written out as they are typed, each underlined in its own colour
function writePlate() {
  const plate = $("plate");
  plate.textContent = "";
  const part = (id: string, color: string | undefined, fallback: string) => {
    const b = document.createElement("b");
    const v = $<HTMLInputElement>(id).value.trim();
    b.textContent = v || fallback;
    if (v && color) {
      b.style.borderColor = color;
    }
    return b;
  };
  plate.append(part("a", picked("a-color"), "you"), " & ", part("b", picked("b-color"), "them"));
}
document.addEventListener("input", writePlate);
writePlate();

$<HTMLFormElement>("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("error").textContent = "";
  const res = await fetch("api/setup", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      k: key,
      room: $<HTMLInputElement>("room").value,
      a: { name: $<HTMLInputElement>("a").value, color: picked("a-color") },
      b: { name: $<HTMLInputElement>("b").value, color: picked("b-color") },
    }),
  }).catch(() => null);
  if (!res || !res.ok) {
    const body = await res?.json().catch(() => null);
    $("error").textContent = body?.error ?? "That didn't work. This setup link may have been used already.";
    return;
  }
  const { links, names } = await res.json();
  $("a-name").textContent = `${names.a}'s key (yours)`;
  $("b-name").textContent = `${names.b}'s key`;
  $("a-link").textContent = links.a;
  $("b-link").textContent = links.b;
  $("only-here").hidden = !/^(localhost|127\..*|\[::1\])$/.test(location.hostname);
  $("form").hidden = true;
  $("done").hidden = false;
});

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.cssText = "position:fixed;opacity:0;pointer-events:none";
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

document.querySelectorAll<HTMLButtonElement>("[data-copy]").forEach((b) =>
  b.addEventListener("click", async () => {
    const ok = await copyText($(b.dataset.copy!).textContent ?? "");
    if (!ok) return;
    b.textContent = "copied";
    setTimeout(() => (b.textContent = "copy"), 1600);
  }),
);
$("enter").addEventListener("click", () => (location.href = "./"));
