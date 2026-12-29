// Draws the room's icon: a lit window on a plain wall, in the evening. One pane is warm and one is blue.
//   node scripts/draw-icons.mjs
// It is one drawing, saved as src/client/icon.svg and as the picture files each kind of device asks for. Only run it
// again after changing the drawing; the pictures it makes are kept in the project. It draws with Chrome, through the
// same Playwright the browser tests use.
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const out = join(dirname(fileURLToPath(import.meta.url)), "../src/client");

/**
 * The drawing, 512 across. `near` is how close we stand to the window. `corner` rounds the picture's own corners, for
 * the places that show it exactly as it is; a phone or a Dock cuts the corners itself, so those get a full square.
 */
const drawing = ({ near = 1, corner = 0 } = {}) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
<defs>
<linearGradient id="wall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5a4d52"/><stop offset="1" stop-color="#3a3138"/></linearGradient>
<radialGradient id="glow-warm"><stop offset="0" stop-color="#ffb35c" stop-opacity=".62"/><stop offset=".55" stop-color="#ff9d45" stop-opacity=".2"/><stop offset="1" stop-color="#ff9d45" stop-opacity="0"/></radialGradient>
<radialGradient id="glow-blue"><stop offset="0" stop-color="#7fb2ee" stop-opacity=".55"/><stop offset=".55" stop-color="#6a9fe0" stop-opacity=".17"/><stop offset="1" stop-color="#6a9fe0" stop-opacity="0"/></radialGradient>
<radialGradient id="warm" cx=".5" cy=".62" r=".85"><stop offset="0" stop-color="#ffe9b8"/><stop offset=".45" stop-color="#ffc565"/><stop offset="1" stop-color="#f0913a"/></radialGradient>
<radialGradient id="blue" cx=".5" cy=".3" r=".95"><stop offset="0" stop-color="#d3e6fb"/><stop offset=".45" stop-color="#86b4ea"/><stop offset="1" stop-color="#4678be"/></radialGradient>
<linearGradient id="wood" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6ede1"/><stop offset="1" stop-color="#d9c8b6"/></linearGradient>
<filter id="soft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="9"/></filter>
<clipPath id="edge"><rect width="512" height="512" rx="${corner}"/></clipPath>
</defs>
<g clip-path="url(#edge)">
<rect width="512" height="512" fill="url(#wall)"/>
<g transform="translate(256 256) scale(${near}) translate(-256 -256)">
<ellipse cx="186" cy="270" rx="250" ry="270" fill="url(#glow-warm)"/>
<ellipse cx="326" cy="270" rx="250" ry="270" fill="url(#glow-blue)"/>
<rect x="128" y="122" width="256" height="276" rx="6" fill="#1d1519" opacity=".5" filter="url(#soft)"/>
<rect x="126" y="112" width="260" height="262" rx="7" fill="url(#wood)"/>
<rect x="146" y="132" width="101" height="224" rx="2" fill="url(#warm)"/>
<rect x="265" y="132" width="101" height="224" rx="2" fill="url(#blue)"/>
<path d="M146 132h101v5H151v219h-5z M265 132h101v5H270v219h-5z" fill="#6b4f3c" opacity=".35"/>
<rect x="108" y="372" width="296" height="24" rx="5" fill="#f8f0e5"/>
<rect x="108" y="388" width="296" height="8" rx="4" fill="#bda993"/>
</g>
</g>
</svg>
`;

// close enough to fill the picture, and further back where a phone may cut it down to a circle
const close = 1.22;
const further = 0.98;
const asItIs = drawing({ near: close, corner: 92 });
writeFileSync(join(out, "icon.svg"), asItIs);

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage();
async function save(name, size, svg) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
  await page.screenshot({ path: join(out, name), omitBackground: true });
  console.log(`${name}: ${size} × ${size}`);
}
await save("icon-192.png", 192, asItIs);
await save("icon-512.png", 512, asItIs);
await save("icon-512-whole.png", 512, drawing({ near: further }));
await save("icon-180.png", 180, drawing({ near: close }));
await browser.close();
