/** Thin helpers over WebGL2. */
export type Gl = WebGL2RenderingContext;

export class Program {
  private readonly gl: Gl;
  private readonly handle: WebGLProgram;
  private readonly locations = new Map<string, WebGLUniformLocation | null>();
  private readonly units = new Map<string, number>();

  constructor(gl: Gl, vertex: string, fragment: string) {
    this.gl = gl;
    this.handle = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(this.handle, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(this.handle);
  }

  /** Separate from linking, so that all programs can compile at the same time first. */
  check(): void {
    const { gl, handle } = this;
    if (!gl.getProgramParameter(handle, gl.LINK_STATUS)) {
      const logs = (gl.getAttachedShaders(handle) ?? []).map((s) => gl.getShaderInfoLog(s)).join('\n');
      throw new Error(`Shader failed: ${gl.getProgramInfoLog(handle)}\n${logs}`);
    }
    const block = gl.getUniformBlockIndex(handle, 'Frame');
    if (block !== gl.INVALID_INDEX) gl.uniformBlockBinding(handle, block, 0);
  }

  use(): this {
    this.gl.useProgram(this.handle);
    return this;
  }

  private at(name: string): WebGLUniformLocation | null {
    let location = this.locations.get(name);
    if (location === undefined) {
      location = this.gl.getUniformLocation(this.handle, name);
      this.locations.set(name, location);
    }
    return location;
  }

  set(name: string, ...v: number[]): this {
    const { gl } = this;
    const at = this.at(name);
    if (v.length === 1) gl.uniform1f(at, v[0]!);
    else if (v.length === 3) gl.uniform3f(at, v[0]!, v[1]!, v[2]!);
    else gl.uniform4f(at, v[0]!, v[1]!, v[2]!, v[3]!);
    return this;
  }

  matrix(name: string, m: Float32Array): this {
    this.gl.uniformMatrix4fv(this.at(name), false, m);
    return this;
  }

  texture(name: string, texture: WebGLTexture): this {
    const { gl } = this;
    let unit = this.units.get(name);
    if (unit === undefined) {
      unit = this.units.size;
      this.units.set(name, unit);
      gl.uniform1i(this.at(name), unit);
    }
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    return this;
  }
}

export interface TextureOptions {
  format: number;
  filter: number;
  wrap: number;
  wrapT?: number;
  levels?: number;
}

export function createTexture(gl: Gl, width: number, height: number, o: TextureOptions): WebGLTexture {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texStorage2D(gl.TEXTURE_2D, o.levels ?? 1, o.format, width, height);
  const mipped = (o.levels ?? 1) > 1;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mipped ? gl.LINEAR_MIPMAP_LINEAR : o.filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, o.filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, o.wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, o.wrapT ?? o.wrap);
  return texture;
}

/** A texture that can be drawn into. */
export class Target {
  readonly texture: WebGLTexture;
  readonly width: number;
  readonly height: number;
  private readonly gl: Gl;
  private readonly frame: WebGLFramebuffer;
  private readonly depth: WebGLRenderbuffer | null;

  constructor(gl: Gl, width: number, height: number, options: TextureOptions, withDepth = false) {
    this.gl = gl;
    this.width = width;
    this.height = height;
    this.texture = createTexture(gl, width, height, options);
    this.frame = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.texture, 0);
    this.depth = withDepth ? gl.createRenderbuffer() : null;
    if (this.depth) {
      gl.bindRenderbuffer(gl.RENDERBUFFER, this.depth);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, width, height);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.depth);
    }
  }

  bind(): void {
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, this.frame);
    this.gl.viewport(0, 0, this.width, this.height);
  }

  /** Copies a multisampled picture of the same size into this one. */
  resolve(from: WebGLFramebuffer): void {
    const { gl, width, height } = this;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.frame);
    gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  }

  dispose(): void {
    this.gl.deleteTexture(this.texture);
    this.gl.deleteFramebuffer(this.frame);
    this.gl.deleteRenderbuffer(this.depth);
  }
}

export interface Attribute {
  size: number;
  /** In floats from the start of the vertex. */
  offset: number;
}

/** Interleaved floats with a vertex array around them. */
export class Mesh {
  count = 0;
  private readonly gl: Gl;
  private readonly array: WebGLVertexArrayObject;
  private readonly buffer: WebGLBuffer;
  private readonly stride: number;
  private capacity = 0;

  constructor(gl: Gl, attributes: readonly Attribute[], data?: Float32Array) {
    this.gl = gl;
    this.stride = attributes.reduce((s, a) => s + a.size, 0);
    this.array = gl.createVertexArray();
    this.buffer = gl.createBuffer();
    gl.bindVertexArray(this.array);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    attributes.forEach((a, i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, a.size, gl.FLOAT, false, this.stride * 4, a.offset * 4);
    });
    if (data) this.update(data, data.length);
  }

  update(data: Float32Array, length: number): void {
    const { gl } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    if (length > this.capacity) {
      this.capacity = data.length;
      gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
    }
    if (length > 0) gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, length);
    this.count = length / this.stride;
  }

  draw(mode: number): void {
    if (this.count === 0) return;
    this.gl.bindVertexArray(this.array);
    this.gl.drawArrays(mode, 0, this.count);
  }
}
