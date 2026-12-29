// The few things of WebGL that the painter of people needs: programs that find their own settings, and pictures to paint into.

/** Pictures are kept with their first row at 0. Only on the page itself is up up, so the last step turns it over. */
const vert = (page: boolean) => `#version 300 es
in vec2 p; out vec2 uv; void main(){ uv = vec2(p.x, p.y * ${page ? "-1.0" : "1.0"}) * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;

export interface Target {
  tex: WebGLTexture;
  fb: WebGLFramebuffer;
  w: number;
  h: number;
}

export class Program {
  private at = new Map<string, WebGLUniformLocation | null>();
  readonly prog: WebGLProgram;
  constructor(
    private gl: WebGL2RenderingContext,
    frag: string,
    name: string,
    page = false,
  ) {
    const prog = (this.prog = gl.createProgram()!);
    for (const [kind, src] of [[gl.VERTEX_SHADER, vert(page)], [gl.FRAGMENT_SHADER, frag]] as const) {
      const sh = gl.createShader(kind)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      gl.attachShader(prog, sh);
    }
    gl.bindAttribLocation(prog, 0, "p");
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(`${name}: ` + (gl.getAttachedShaders(prog) ?? []).map((s) => gl.getShaderInfoLog(s)).join(" "));
  }
  /** Numbers, vectors, or a list of vectors of the same kind. */
  use(set: Record<string, number | readonly number[] | readonly (readonly number[])[]>, pictures: Record<string, WebGLTexture>) {
    const gl = this.gl;
    gl.useProgram(this.prog);
    let unit = 0;
    for (const [k, t] of Object.entries(pictures)) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.uniform1i(this.where(k), unit++);
    }
    for (const [k, v] of Object.entries(set)) {
      const at = this.where(k);
      if (typeof v === "number") {
        gl.uniform1f(at, v);
        continue;
      }
      const size = typeof v[0] === "number" ? v.length : v[0]!.length;
      const all = v.flat() as number[];
      if (size === 2) gl.uniform2fv(at, all);
      else if (size === 3) gl.uniform3fv(at, all);
      else gl.uniform4fv(at, all);
    }
  }
  private where(k: string) {
    if (!this.at.has(k)) this.at.set(k, this.gl.getUniformLocation(this.prog, k));
    return this.at.get(k)!;
  }
}

export function texture(gl: WebGL2RenderingContext, small: number = gl.LINEAR): WebGLTexture {
  const t = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, small);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  return t;
}

/** Somewhere to paint that can be read again. `fine` keeps more than 256 steps of each colour, where the chip can. */
export function target(gl: WebGL2RenderingContext, w: number, h: number, opts: { fine?: boolean; smaller?: boolean } = {}): Target {
  const tex = texture(gl, opts.smaller ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
  if (opts.fine) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
  else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  const fb = gl.createFramebuffer()!;
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  return { tex, fb, w, h };
}

export function free(gl: WebGL2RenderingContext, t: Target | null) {
  if (!t) return;
  gl.deleteFramebuffer(t.fb);
  gl.deleteTexture(t.tex);
}
