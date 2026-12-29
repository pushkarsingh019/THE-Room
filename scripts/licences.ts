// The licences of everything that is built into the room, in one text: for dist/client/licences.txt.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Some packages say which licence they are under, and bring no text of it. This is what stands where they are made. */
const NOT_IN_THE_PACKAGE: [RegExp, "MIT" | "Apache-2.0", string][] = [
  [/^@excalidraw\/excalidraw$/, "MIT", "Copyright (c) 2020 Excalidraw"],
  [/^@radix-ui\//, "MIT", "Copyright (c) 2022 WorkOS"],
  [/^qrcode-generator$/, "MIT", "Copyright (c) 2009 Kazuhiko Arase"],
  [/^seedrandom$/, "MIT", "Copyright 2019 David Bau"],
  [/^@tensorflow\/tfjs-/, "Apache-2.0", "Copyright Google LLC"],
];

/** The drawing board's lettering, which comes with Excalidraw without a word about whose it is. */
const LETTERING = `Excalifont: Copyright (c) 2024 by Excalidraw
Virgil: Copyright (c) 2011 by Your Own Font Foundry
Cascadia Code: Copyright (c) 2019 - Present, Microsoft Corporation, with Reserved Font Name Cascadia Code
Lilita One: Copyright (c) 2011 Juan Montoreano (juan@remolacha.biz), with Reserved Font Name Lilita
Nunito: Copyright 2014 The Nunito Project Authors (https://github.com/googlefonts/nunito)

These five are under the SIL Open Font License, Version 1.1, which is in full under Caveat above.`;

const text = (path: string) => readFileSync(path, "utf8").trim();

export function licences(root: string, folders: Iterable<string>): string {
  const modules = join(root, "node_modules");
  const MIT = text(join(modules, "react/LICENSE")).replace(/^[\s\S]*?(?=Permission is hereby granted)/, "");
  const APACHE = text(join(modules, "long/LICENSE"));
  const COMIC = `MIT License\n\n${["2018 Shannon Miwa", "2023 Jesus Gonzalez", "2023 Rodrigo Batista de Moraes", "2024 Fini Jastrow", "2024 Kyle Beechly"].map((who) => `Copyright (c) ${who}\n`).join("")}\n${MIT}`;
  const parts: string[] = [];
  const add = (what: string, terms: string) => parts.push(`${"=".repeat(80)}\n${what}\n\n${terms}\n`);

  for (const font of ["bricolage-grotesque", "caveat"]) add(`The font ${font}`, text(join(modules, "@fontsource-variable", font, "LICENSE")));
  add("The drawing board's lettering", LETTERING);
  add("The drawing board's font Comic Shanns", COMIC);
  add("The room's own shaders: `hash`, one line of Hash without Sine", `MIT License\n\nCopyright (c) 2014 David Hoskins\n\n${MIT}`);

  for (const folder of [...folders].sort()) {
    const { name, version, license } = JSON.parse(text(join(folder, "package.json")));
    const files = readdirSync(folder).filter((f) => /^(licen[sc]e|copying|notice)/i.test(f)).sort();
    const known = NOT_IN_THE_PACKAGE.find(([which]) => which.test(name));
    if (files.length) add(`${name} ${version}`, files.map((f) => text(join(folder, f))).join("\n\n"));
    else if (known && known[1] === license) add(`${name} ${version}`, `${known[1]}\n\n${known[2]}\n\n${license === "MIT" ? MIT : APACHE}`);
    else throw new Error(`${name} is built into the room, but its licence is not known: add it to scripts/licences.ts`);
  }
  return `The room itself is under the licence in its own LICENSE file. These are the terms of what others made and it contains.\n\n${parts.join("\n")}`;
}
