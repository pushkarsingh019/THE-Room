// The few things we ask of the graphics chip, in short.
export type GL = WebGL2RenderingContext;

export interface Picture {
  tex: WebGLTexture;
  w: number;
  h: number;
}
export interface Target extends Picture {
  fb: WebGLFramebuffer;
}

/** A program, with its settings by name. */
export class Program {
  readonly id: WebGLProgram;
  private at = new Map<string, WebGLUniformLocation | null>();
  private units = new Map<string, number>();

  constructor(
    readonly gl: GL,
    vert: string,
    frag: string,
    attributes: string[] = [],
  ) {
    const id = gl.createProgram()!;
    for (const [kind, src] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]] as const) {
      const sh = gl.createShader(kind)!;
      gl.shaderSource(sh, `#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\nprecision highp sampler2DArray;\n${src}`);
      gl.compileShader(sh);
      gl.attachShader(id, sh);
    }
    attributes.forEach((a, i) => gl.bindAttribLocation(id, i, a));
    gl.linkProgram(id);
    this.id = id;
  }

  /** Told apart from making it, so that the browser can make several at once. */
  check() {
    const gl = this.gl;
    if (gl.getProgramParameter(this.id, gl.LINK_STATUS) || gl.isContextLost()) return;
    const why = (gl.getAttachedShaders(this.id) ?? []).map((s) => gl.getShaderInfoLog(s)).join("\n");
    throw new Error("the room's light could not be set up: " + why + gl.getProgramInfoLog(this.id));
  }

  use() {
    this.gl.useProgram(this.id);
    return this;
  }
  private u(name: string) {
    if (!this.at.has(name)) this.at.set(name, this.gl.getUniformLocation(this.id, name));
    return this.at.get(name)!;
  }
  f(name: string, ...v: number[]) {
    const gl = this.gl;
    const at = this.u(name);
    if (v.length === 1) gl.uniform1f(at, v[0]!);
    else if (v.length === 2) gl.uniform2f(at, v[0]!, v[1]!);
    else if (v.length === 3) gl.uniform3f(at, v[0]!, v[1]!, v[2]!);
    else gl.uniform4f(at, v[0]!, v[1]!, v[2]!, v[3]!);
    return this;
  }
  i(name: string, v: number) {
    this.gl.uniform1i(this.u(name), v);
    return this;
  }
  many(name: string, size: 1 | 2 | 3 | 4, v: Float32Array | number[]) {
    const at = this.u(`${name}[0]`);
    if (v.length) this.gl[`uniform${size}fv`](at, v);
    return this;
  }
  matrix(name: string, m: Float32Array) {
    this.gl.uniformMatrix4fv(this.u(name), false, m);
    return this;
  }
  matrices(name: string, m: Float32Array) {
    this.gl.uniformMatrix4fv(this.u(`${name}[0]`), false, m);
    return this;
  }
  /** Hand it a picture. Each name keeps its own place among the sixteen. */
  tex(name: string, t: WebGLTexture, kind: number = this.gl.TEXTURE_2D) {
    let n = this.units.get(name);
    if (n === undefined) {
      n = this.units.size;
      this.units.set(name, n);
      this.gl.uniform1i(this.u(name), n);
    }
    this.gl.activeTexture(this.gl.TEXTURE0 + n);
    this.gl.bindTexture(kind, t);
    return this;
  }
}

export function smoothly(gl: GL, kind: number, min: number, mag: number = gl.LINEAR, wrap: number = gl.CLAMP_TO_EDGE) {
  gl.texParameteri(kind, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(kind, gl.TEXTURE_WRAP_T, wrap);
  gl.texParameteri(kind, gl.TEXTURE_MIN_FILTER, min);
  gl.texParameteri(kind, gl.TEXTURE_MAG_FILTER, mag);
}

/** A picture on the chip. With `mips` it also looks right from far off and at a slant. */
export function send(gl: GL, src: TexImageSource, o: { mips?: boolean; exact?: boolean; grey?: boolean; was?: WebGLTexture } = {}): Picture {
  const tex = o.was ?? gl.createTexture()!;
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  if (o.grey) gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, src);
  else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, src);
  smoothly(gl, gl.TEXTURE_2D, o.exact ? gl.NEAREST : o.mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR, o.exact ? gl.NEAREST : gl.LINEAR);
  if (o.mips) {
    gl.generateMipmap(gl.TEXTURE_2D);
    const aniso = gl.getExtension("EXT_texture_filter_anisotropic");
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  }
  const [w, h] = [(src as any).width as number, (src as any).height as number];
  return { tex, w, h };
}

/** Somewhere to draw to that can be looked at afterwards. */
export function target(gl: GL, w: number, h: number, format: number, levels = 1): Target {
  const tex = gl.createTexture()!;
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texStorage2D(gl.TEXTURE_2D, levels, format, w, h);
  smoothly(gl, gl.TEXTURE_2D, levels > 1 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
  const fb = gl.createFramebuffer()!;
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  return { tex, fb, w, h };
}

/** Only how far things are, for shadows. */
export function depths(gl: GL, w: number, h: number): Target {
  const tex = gl.createTexture()!;
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, w, h);
  smoothly(gl, gl.TEXTURE_2D, gl.NEAREST, gl.NEAREST);
  const fb = gl.createFramebuffer()!;
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, tex, 0);
  gl.drawBuffers([gl.NONE]);
  gl.readBuffer(gl.NONE);
  return { tex, fb, w, h };
}

/** Four looks at every point along an edge, and then one smooth picture of it. */
export class Smooth {
  private fb: WebGLFramebuffer;
  private colour: WebGLRenderbuffer;
  private depth: WebGLRenderbuffer;
  private out: Target | null = null;
  w = 0;
  h = 0;
  /** the most that was asked for of late, and how often since */
  private most = [0, 0, 0] as [number, number, number];
  constructor(private gl: GL) {
    this.fb = gl.createFramebuffer()!;
    this.colour = gl.createRenderbuffer()!;
    this.depth = gl.createRenderbuffer()!;
  }
  /** Get it ready for a picture of this size, empty. */
  begin(w: number, h: number) {
    const gl = this.gl;
    // A little bigger than asked for, so that something being moved does not make a new one every time. What stands behind
    // the people and what is on the table are asked for in turn, and seldom are the same shape: it is made big enough for
    // both, and smaller again only when for a while nobody has needed a third of it.
    const big = (n: number) => Math.ceil(n / 128 + 1) * 128;
    this.most = [Math.max(this.most[0], w), Math.max(this.most[1], h), this.most[2] + 1];
    const grow = w > this.w || h > this.h;
    const [W, H] = [big(this.most[0]), big(this.most[1])];
    const seldom = this.most[2] >= 150;
    if (seldom) this.most = [0, 0, 0];
    if (grow || (seldom && W * H * 3 < this.w * this.h)) {
      this.w = grow ? Math.max(this.w, big(w)) : W;
      this.h = grow ? Math.max(this.h, big(h)) : H;
      const n = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) as number);
      gl.bindRenderbuffer(gl.RENDERBUFFER, this.colour);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, gl.RGBA8, this.w, this.h);
      gl.bindRenderbuffer(gl.RENDERBUFFER, this.depth);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, gl.DEPTH_COMPONENT24, this.w, this.h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, this.colour);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.depth);
      if (this.out) {
        gl.deleteFramebuffer(this.out.fb);
        gl.deleteTexture(this.out.tex);
      }
      this.out = target(gl, this.w, this.h, gl.RGBA8);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }
  end(w: number, h: number): Target {
    const gl = this.gl;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.fb);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.out!.fb);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);
    return this.out!;
  }
}
