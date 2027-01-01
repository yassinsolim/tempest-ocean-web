import type { Gl } from './gl';

interface Range {
  offset: number;
  count: number;
}

/**
 * Square grids around the viewer, each twice as coarse as the one inside it. Every level is snapped to its own
 * cells, so vertices stay where they are on the water while the viewer moves.
 */
export class OceanGrid {
  readonly levels: number;
  private readonly gl: Gl;
  private readonly half: number;
  private readonly cell: number;
  private readonly array: WebGLVertexArrayObject;
  private readonly full: Range;
  /** A level with a hole for the finer one, which can sit in four places. */
  private readonly rings: Range[];

  /** `half` is half the width of a level in cells, and must be a multiple of 4. */
  constructor(gl: Gl, half: number, cell: number, levels: number) {
    this.gl = gl;
    this.half = half;
    this.cell = cell;
    this.levels = levels;
    const side = 2 * half + 1;
    const vertices = new Float32Array(2 * side * side);
    for (let z = 0, o = 0; z < side; z++) {
      for (let x = 0; x < side; x++) {
        vertices[o++] = x - half;
        vertices[o++] = z - half;
      }
    }
    const indices: number[] = [];
    const build = (skip: (x: number, z: number) => boolean): Range => {
      const offset = indices.length;
      for (let z = 0; z < side - 1; z++) {
        for (let x = 0; x < side - 1; x++) {
          if (skip(x - half, z - half)) continue;
          const a = z * side + x;
          indices.push(a, a + side, a + 1, a + 1, a + side, a + side + 1);
        }
      }
      return { offset: offset * 4, count: indices.length - offset };
    };
    this.full = build(() => false);
    const q = half / 2;
    this.rings = [0, 1, 2, 3].map((k) => {
      const dx = k & 1;
      const dz = k >> 1;
      return build((x, z) => x >= dx - q && x < dx + q && z >= dz - q && z < dz + q);
    });

    this.array = gl.createVertexArray();
    gl.bindVertexArray(this.array);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(indices), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
  }

  draw(x: number, z: number, setLevel: (originX: number, originZ: number, cell: number, half: number) => void): void {
    const { gl } = this;
    gl.bindVertexArray(this.array);
    let innerX = 0;
    let innerZ = 0;
    for (let level = 0; level < this.levels; level++) {
      const cell = this.cell * 2 ** level;
      const originX = Math.floor(x / (2 * cell)) * 2 * cell;
      const originZ = Math.floor(z / (2 * cell)) * 2 * cell;
      const range =
        level === 0 ? this.full : this.rings[Math.round((innerX - originX) / cell) + 2 * Math.round((innerZ - originZ) / cell)]!;
      setLevel(originX, originZ, cell, this.half);
      gl.drawElements(gl.TRIANGLES, range.count, gl.UNSIGNED_INT, range.offset);
      innerX = originX;
      innerZ = originZ;
    }
  }
}
