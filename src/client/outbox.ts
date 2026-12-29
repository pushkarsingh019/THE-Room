// Getting changes ready to send: small ones to the same thing become one, and none is ever too big to go.
import { LIMITS, type Op } from "../shared/doc";
import { MAX_OPS_BATCH_BYTES, MAX_OPS_BATCH_COUNT, type FixItem } from "../shared/protocol";
import { canJoin, joinedBase } from "../shared/words";

const encoder = new TextEncoder();
const ENVELOPE = 160; // what is wrapped around the changes: {"t":"ops","cid":"...","writer":"...","seq":...,"ops":[]}

/** Normalize an op before queuing so oversized pasted text or invalid payloads never poison the wire/outbox. */
export function normalizeOpForWire(op: Op): Op {
  if (op.op === "put" && op.obj.type === "note" && typeof op.obj.props?.text === "string" && op.obj.props.text.length > LIMITS.noteText) {
    return { op: "put", obj: { ...op.obj, props: { ...op.obj.props, text: op.obj.props.text.slice(0, LIMITS.noteText) } } };
  }
  if (op.op === "patch" && typeof op.props?.text === "string" && op.props.text.length > LIMITS.noteTextMost) {
    return { ...op, props: { ...op.props, text: op.props.text.slice(0, LIMITS.noteTextMost) } };
  }
  return op;
}

function opWireBytes(op: Op): number {
  return encoder.encode(JSON.stringify(op)).byteLength + 1;
}

/** Whether one change is more than can be sent at once. */
export function tooBig(op: Op, maxBytes = MAX_OPS_BATCH_BYTES): boolean {
  return ENVELOPE + opWireBytes(op) > maxBytes;
}

export function mergePatch(a: Extract<Op, { op: "patch" }>, b: Extract<Op, { op: "patch" }>): Op {
  return {
    op: "patch",
    id: a.id,
    ...(a.set || b.set ? { set: { ...a.set, ...b.set } } : {}),
    ...(a.props || b.props ? { props: { ...a.props, ...b.props }, ...joinedBase(a, b) } : {}),
    ...(a.state || b.state ? { state: { ...a.state, ...b.state } } : {}),
  };
}

/**
 * Compact consecutive patch ops for the same object in an op list (unless they must stay apart: see canJoin, also for `many`).
 * Two that would be too big together stay apart: a drawing made while the line was down can be larger than one message.
 */
export function compactOps(ops: Op[], maxBytes = MAX_OPS_BATCH_BYTES, many = false): Op[] {
  const out: Op[] = [];
  for (const raw of ops) {
    const op = normalizeOpForWire(raw);
    const prev = out[out.length - 1];
    if (prev && prev.op === "patch" && op.op === "patch" && prev.id === op.id && canJoin(prev, op, many || out.length > 20)) {
      const both = mergePatch(prev, op);
      if (!tooBig(both, maxBytes)) {
        out[out.length - 1] = both;
        continue;
      }
    }
    out.push(op);
  }
  return out;
}

/** Split an op list into batches that strictly obey both count and UTF-8 byte limits, dropping oversized individual ops. */
export function splitOpsForWire(ops: Op[], maxCount = MAX_OPS_BATCH_COUNT, maxBytes = MAX_OPS_BATCH_BYTES, many = false): Op[][] {
  const compacted = compactOps(ops, maxBytes, many);
  const chunks: Op[][] = [];
  let cur: Op[] = [];
  let curBytes = ENVELOPE;
  for (const op of compacted) {
    const opBytes = opWireBytes(op);
    if (ENVELOPE + opBytes > maxBytes) continue; // Never enqueue a single op that exceeds the wire budget
    if (cur.length > 0 && (cur.length >= maxCount || curBytes + opBytes > maxBytes)) {
      chunks.push(cur);
      cur = [];
      curBytes = ENVELOPE;
    }
    cur.push(op);
    curBytes += opBytes;
  }
  if (cur.length) chunks.push(cur);
  return chunks;
}

/** The activities that asked for something in these changes and, going by the room's corrections, did not get it. */
export function refusedState(sent: Op[], fixes: FixItem[]): string[] {
  const text = (v: unknown) => JSON.stringify(v ?? null); // (a key that has gone and one that is null are the same here)
  return fixes
    .filter(({ id, obj, soft }) => {
      if (soft || !obj) return false;
      const asked = Object.assign({}, ...sent.map((op) => (op.op === "patch" && op.id === id ? op.state : null)));
      return Object.keys(asked).some((k) => text(asked[k]) !== text(obj.props.state?.[k]));
    })
    .map((f) => f.id);
}
