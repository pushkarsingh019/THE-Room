// The little arithmetic of putting boards in a room: 4 by 4, column by column, as the graphics chip has it.
export type V3 = [number, number, number];
export type M4 = Float32Array;

export const mul = (a: M4, b: M4): M4 => {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r]! * b[c * 4]! + a[4 + r]! * b[c * 4 + 1]! + a[8 + r]! * b[c * 4 + 2]! + a[12 + r]! * b[c * 4 + 3]!;
  return o;
};
/** From three directions and a place. */
export const frame = (x: V3, y: V3, z: V3, at: V3): M4 => new Float32Array([...x, 0, ...y, 0, ...z, 0, ...at, 1]);
export const move = (x: number, y: number, z: number): M4 => frame([1, 0, 0], [0, 1, 0], [0, 0, 1], [x, y, z]);
export const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
/** The other way round, for something that is only turned and moved. */
export const back = (m: M4): M4 => {
  const [x, y, z, t] = [0, 4, 8, 12].map((i) => [m[i]!, m[i + 1]!, m[i + 2]!] as V3) as [V3, V3, V3, V3];
  return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, t), -dot(y, t), -dot(z, t), 1]);
};
export const lookFrom = (eye: V3, to: V3): M4 => {
  const z = unit([eye[0] - to[0], eye[1] - to[1], eye[2] - to[2]]);
  const x = unit(cross([0, 1, 0], z));
  return back(frame(x, cross(z, x), z, eye));
};
/** As an eye sees. `tall`: how much of the world is seen from top to bottom one metre off. */
export const seeing = (tall: number, aspect: number, near: number, far: number, shift: [number, number] = [0, 0]): M4 => {
  const f = 2 / tall;
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, shift[0], shift[1], (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0]);
};
/** As the sun sees: nothing gets smaller. */
export const flat = (w: number, h: number, near: number, far: number): M4 => new Float32Array([2 / w, 0, 0, 0, 0, 2 / h, 0, 0, 0, 0, 2 / (near - far), 0, 0, 0, (far + near) / (near - far), 1]);
/** Turned about the upright axis: 0 looks along x, and further on it comes toward you. */
export const alongWall = (a: number): V3 => [Math.cos(a), 0, Math.sin(a)];
