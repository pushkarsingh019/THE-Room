// Builds the room into dist/: the page, the kit, and each activity, with a deterministic content-derived build hash.
import { createHash } from "node:crypto";
import { cpSync, existsSync, globSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import type { BunPlugin } from "bun";
import { licences } from "./licences";

const root = join(import.meta.dir, "..");
const src = join(root, "src");
const out = process.env.ROOM_OUT ?? join(root, "dist");

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, "client/fonts"), { recursive: true });
mkdirSync(join(out, "kit"), { recursive: true });

// One library tries WebAssembly for big numbers before falling back to plain ones. The room's pages do not allow
// WebAssembly, so it would only leave an error in the console: go straight to the plain ones.
const plainNumbers: BunPlugin = {
  name: "plain-numbers",
  setup(b) {
    b.onLoad({ filter: /node_modules\/long\/.*\.js$/ }, ({ path }) => ({
      contents: readFileSync(path, "utf8").replace("new WebAssembly.Instance(", "null && new WebAssembly.Instance("),
      loader: "js",
    }));
  },
};

// The drawing board is Excalidraw, which brings a great deal the room never uses: turning written diagrams into drawings,
// fifty languages, and cutting fonts up to export a picture. Without them it is a third of the size, and one file. (They are
// installed all the same, and three packages among them have known faults: package.json's `overrides` asks for mended ones.)
const NOT_NEEDED = /mermaid-to-excalidraw$|\/locales\/(?!en-)|\/subset-(worker|shared)\.chunk/;
// It would also look for a font it cannot find on somebody else's server. Here it only ever asks the room.
const THEIR_FONTS = /`https:\/\/esm\.sh\/.{0,200}?\/dist\/prod\/`/;
let fontsKeptHome = false;
const excalidraw: BunPlugin = {
  name: "excalidraw",
  setup(b) {
    b.onResolve({ filter: NOT_NEEDED }, (a) => ({ path: basename(a.path), namespace: "not-needed" }));
    b.onLoad({ filter: /.*/, namespace: "not-needed" }, () => ({ contents: "export default {};", loader: "js" }));
    b.onLoad({ filter: /@excalidraw\/excalidraw\/dist\/prod\/chunk-.*\.js$/ }, (a) => {
      const text = readFileSync(a.path, "utf8");
      const contents = text.replace(THEIR_FONTS, "location.origin");
      if (contents !== text) fontsKeptHome = true;
      return { contents, loader: "js" };
    });
    // the font of its own buttons, which are never shown
    b.onLoad({ filter: /@excalidraw\/excalidraw\/dist\/prod\/index\.css$/ }, (a) => ({
      contents: readFileSync(a.path, "utf8").replace(/@font-face\s*\{[^}]*\}/g, ""),
      loader: "css",
    }));
  },
};

/** The folders of the packages whose code went into the room: whose licences have to go along with it. */
const builtIn = new Set<string>();

/** `whole` keeps modules that only register themselves, which the bundler would otherwise leave out. */
async function bundle(entrypoints: string[], outdir: string, whole = false) {
  const res = await Bun.build({
    entrypoints,
    outdir,
    target: "browser",
    format: "esm",
    minify: true,
    naming: "[name].[ext]",
    conditions: ["production"],
    plugins: [excalidraw, plainNumbers],
    define: { "process.env.NODE_ENV": '"production"' },
    ignoreDCEAnnotations: whole,
    metafile: true,
  });
  if (!res.success) {
    for (const log of res.logs) console.error(log);
    process.exit(1);
  }
  for (const path of Object.keys(res.metafile!.inputs)) {
    const folder = /^.*node_modules\/(?:@[^/]+\/)?[^/]+/.exec(path)?.[0];
    if (folder) builtIn.add(resolve(folder));
  }
}

// 1. Bundle JS and copy static assets before computing a deterministic content hash
await bundle([join(src, "client/main.tsx"), join(src, "client/setup.ts")], join(out, "client"));
renameSync(join(out, "client/main.js"), join(out, "client/app.js"));
for (const file of ["app.webmanifest", "icon.svg", "icon-180.png", "icon-192.png", "icon-512.png", "icon-512-whole.png"]) {
  cpSync(join(src, "client", file), join(out, "client", file));
}
cpSync(join(src, "client/lifelike/room"), join(out, "client/room"), { recursive: true });
cpSync(join(src, "client/lifelike/outside"), join(out, "client/outside"), { recursive: true, filter: (f) => !f.endsWith(".json") });
cpSync(join(src, "client/wall/pictures"), join(out, "client/wall"), { recursive: true });
cpSync(join(src, "client/music/boards.webp"), join(out, "client/boards.webp"));
for (const [pkg, file] of [
  ["bricolage-grotesque", "bricolage-grotesque-latin-opsz-normal.woff2"],
  ["bricolage-grotesque", "bricolage-grotesque-latin-ext-opsz-normal.woff2"],
  ["caveat", "caveat-latin-wght-normal.woff2"],
] as const) {
  cpSync(join(root, "node_modules/@fontsource-variable", pkg, "files", file), join(out, "client/fonts", file));
}

// finding a person's outline: a worker of its own, fetched only when somebody sits down at the table
await bundle([join(src, "client/lifelike/cut/worker.ts")], join(out, "client"), true);
renameSync(join(out, "client/worker.js"), join(out, "client/cut.js"));
cpSync(join(src, "client/lifelike/cut/model"), join(out, "client/cut-model"), { recursive: true });

// the needle of the record player, which runs where the browser makes its sound and not in the page
await bundle([join(src, "client/music/worklet.ts")], join(out, "client"), true);
renameSync(join(out, "client/worklet.js"), join(out, "client/needle.js"));
// and the line its sound comes over, in a thread of its own
await bundle([join(src, "client/music/line-worker.ts")], join(out, "client"), true);
renameSync(join(out, "client/line-worker.js"), join(out, "client/line.js"));

// how the marigold blanket falls: in a thread of its own, started only where there is one
await bundle([join(src, "client/lifelike/throw/worker.ts")], join(out, "client"), true);
renameSync(join(out, "client/worker.js"), join(out, "client/cloth.js"));

await bundle([join(src, "activities/kit.ts")], join(out, "kit"));

const activities = readdirSync(join(src, "activities"))
  .filter((d) => existsSync(join(src, "activities", d, "manifest.json")))
  .sort();
for (const id of activities) {
  const from = join(src, "activities", id);
  const to = join(out, "activities", id);
  mkdirSync(to, { recursive: true });
  await bundle([join(from, existsSync(join(from, "main.tsx")) ? "main.tsx" : "main.ts")], to);
  cpSync(join(from, "manifest.json"), join(to, "manifest.json"));
  // anything else it needs as it is: pictures, sounds
  if (existsSync(join(from, "static"))) cpSync(join(from, "static"), to, { recursive: true });
}
// The drawing board's lettering. Its Chinese font alone is 12 MB, so those words are written in the device's own;
// Assistant is the font of buttons that are never shown, and Liberation is only for a server that draws pictures (and is an
// old one, under the GPL, whose terms the room does not want to pass on).
cpSync(join(root, "node_modules/@excalidraw/excalidraw/dist/prod/fonts"), join(out, "activities/draw/fonts"), {
  recursive: true,
  filter: (from) => !["Xiaolai", "Assistant", "Liberation"].includes(basename(from)),
});
if (!fontsKeptHome) {
  console.error("Excalidraw has changed: the address it falls back to for fonts was not found, so it could ask an outside server.");
  process.exit(1);
}

// Whoever's work is built in may ask that their name and their terms go along with it. The bundler leaves them out.
writeFileSync(join(out, "client/licences.txt"), licences(root, builtIn));

// 2. Compute a deterministic content hash across all compiled artifacts, templates, and server/shared sources
// Including server/shared ensures server-only deploys always get a distinct build ID for health verification.
const hash = createHash("sha256");
const feedFiles = (dir: string, prefix: string) => {
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const entry of entries) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) feedFiles(p, `${prefix}/${entry.name}`);
    else {
      hash.update(`${prefix}/${entry.name}`);
      hash.update(readFileSync(p));
    }
  }
};
// the room's own styles, and then those of each part of it, which live beside that part
const styles = [join(src, "client/styles.css"), ...globSync("**/*.css", { cwd: join(src, "client") }).filter((f) => f !== "styles.css").sort().map((f) => join(src, "client", f))];
feedFiles(out, "dist");
feedFiles(join(src, "server"), "src/server");
feedFiles(join(src, "shared"), "src/shared");
for (const tpl of [
  join(src, "client/index.html"),
  join(src, "client/setup.html"),
  ...styles,
  join(src, "activities/kit.css"),
  ...activities.map((id) => join(src, "activities", id, "index.html")),
]) {
  hash.update(readFileSync(tpl));
}
const v = hash.digest("hex").slice(0, 12);

// 3. Stamp versioned URLs into HTML and CSS (including those of fonts and pictures, so that a changed one is fetched again)
const stampCss = (from: string[], to: string) =>
  writeFileSync(to, from.map((f) => readFileSync(f, "utf8")).join("\n").replace(/(\.(?:woff2|webp))(?=\))/g, `$1?v=${v}`));
const page = (from: string, to: string) =>
  writeFileSync(
    to,
    readFileSync(from, "utf8")
      .replaceAll("__V__", v)
      .replace(/(\.woff2)(?=\)|")/g, `$1?v=${v}`),
  );

stampCss(styles, join(out, "client/app.css"));
stampCss([join(src, "activities/kit.css")], join(out, "kit/kit.css"));
page(join(src, "client/index.html"), join(out, "client/index.html"));
page(join(src, "client/setup.html"), join(out, "client/setup.html"));
for (const id of activities) {
  page(join(src, "activities", id, "index.html"), join(out, "activities", id, "index.html"));
}

writeFileSync(join(out, "build.txt"), v + "\n");
console.log(`built ${v}: room, kit, activities [${activities.join(", ")}] → ${out}`);
