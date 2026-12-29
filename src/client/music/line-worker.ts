// The thread that line.ts runs in. (Built into a file of its own, line.js: see scripts/build.ts.)
import { canUnpack, startLine, type ToLine } from "./line";

const page = self as unknown as { postMessage(m: unknown): void; onmessage: ((e: MessageEvent<ToLine>) => void) | null };
const line = startLine((m) => page.postMessage(m));
page.onmessage = ({ data }) => line(data);
page.postMessage({ ready: canUnpack() });
