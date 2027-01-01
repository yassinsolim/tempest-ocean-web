import { add, invert, lookAt, mirrorY, multiply, orthographic, rotate, scale, type Mat4, type Vec3 } from '../math';
import type { OceanEngine } from '../ocean/engine';
import { CASCADES, patchLength } from '../ocean/field';
import type { Helicopter } from '../vessels/helicopter';
import type { Vessel, VesselId } from '../vessels/vessel';
import { SUN_POWER, type Light } from '../weather/light';
import type { Strike } from '../weather/lightning';
import type { Camera } from './camera';
import { createTexture, Mesh, Program, Target, type Gl, type TextureOptions } from './gl';
import { OceanGrid } from './grid';
import { buildModel, SEARCHLIGHT, type Model } from './models';
import type { Particles } from './particles';
import type { Wake } from './wake';
import frameGlsl from './shaders/frame.glsl?raw';
import skyGlsl from './shaders/sky.glsl?raw';
import quadVert from './shaders/quad.vert.glsl?raw';
import noiseFrag from './shaders/noise.frag.glsl?raw';
import atmosphereFrag from './shaders/atmosphere.frag.glsl?raw';
import skymapFrag from './shaders/skymap.frag.glsl?raw';
import skyFrag from './shaders/sky.frag.glsl?raw';
import oceanVert from './shaders/ocean.vert.glsl?raw';
import oceanFrag from './shaders/ocean.frag.glsl?raw';
import vesselVert from './shaders/vessel.vert.glsl?raw';
import vesselFrag from './shaders/vessel.frag.glsl?raw';
import depthFrag from './shaders/depth.frag.glsl?raw';
import wakeVert from './shaders/wake.vert.glsl?raw';
import wakeFrag from './shaders/wake.frag.glsl?raw';
import particleVert from './shaders/particle.vert.glsl?raw';
import particleFrag from './shaders/particle.frag.glsl?raw';
import rainVert from './shaders/rain.vert.glsl?raw';
import rainFrag from './shaders/rain.frag.glsl?raw';
import boltVert from './shaders/bolt.vert.glsl?raw';
import boltFrag from './shaders/bolt.frag.glsl?raw';
import beamVert from './shaders/beam.vert.glsl?raw';
import beamFrag from './shaders/beam.frag.glsl?raw';
import lampVert from './shaders/lamp.vert.glsl?raw';
import lampFrag from './shaders/lamp.frag.glsl?raw';
import downFrag from './shaders/down.frag.glsl?raw';
import upFrag from './shaders/up.frag.glsl?raw';
import finalFrag from './shaders/final.frag.glsl?raw';

export type Detail = 'high' | 'low';

const SETTINGS = {
  high: { half: 96, cell: 0.28, levels: 11, sky: 512, samples: 4, shadow: 2048, wake: 1024, rain: 9000 },
  low: { half: 48, cell: 0.5, levels: 10, sky: 256, samples: 0, shadow: 1024, wake: 512, rain: 3500 },
} as const;

const BLOOM_LEVELS = 6;
const FRAME_FLOATS = 104;
const SPOT_ANGLE = 0.2;

export interface Scene {
  ocean: OceanEngine;
  time: number;
  camera: Camera;
  vessel: Vessel;
  light: Light;
  /** Wind velocity, m/s. */
  wind: Vec3;
  cover: number;
  storm: number;
  rain: number;
  /** Cloud drift. */
  drift: [number, number];
  glow: number;
  foam: number;
  flash: number;
  strike: Strike | null;
  wake: Wake;
  particles: Particles;
  exposure: number;
  searchlight: boolean;
}

interface Built {
  model: Model;
  meshes: Mesh[];
}

const PROGRAMS = {
  noise: [quadVert, noiseFrag],
  atmosphere: [quadVert, atmosphereFrag],
  skymap: [quadVert, skyGlsl + skymapFrag],
  sky: [quadVert, skyGlsl + skyFrag],
  ocean: [oceanVert, oceanFrag],
  vessel: [vesselVert, vesselFrag],
  depth: [vesselVert, depthFrag],
  wake: [wakeVert, wakeFrag],
  particle: [particleVert, particleFrag],
  rain: [rainVert, rainFrag],
  bolt: [boltVert, boltFrag],
  beam: [beamVert, beamFrag],
  lamp: [lampVert, lampFrag],
  down: [quadVert, downFrag],
  up: [quadVert, upFrag],
  final: [quadVert, finalFrag],
} as const;

const attributes = (...sizes: number[]): { size: number; offset: number }[] => {
  let offset = 0;
  return sizes.map((size) => ({ size, offset: (offset += size) - size }));
};

export class Renderer {
  readonly gl: Gl;
  readonly detail: Detail;
  private readonly canvas: HTMLCanvasElement;
  private readonly programs: Record<keyof typeof PROGRAMS, Program>;
  private readonly settings: (typeof SETTINGS)[Detail];
  private readonly float: boolean;
  private readonly colorFormat: TextureOptions;
  private readonly frameData = new Float32Array(FRAME_FLOATS);
  private readonly frameBuffer: WebGLBuffer;
  private readonly empty: WebGLVertexArrayObject;
  private readonly grid: OceanGrid;
  private readonly noise: Target;
  private readonly atmosphere: Target;
  private readonly skymap: Target;
  private readonly wakeMap: Target;
  private readonly shadowTexture: WebGLTexture;
  private readonly shadowFrame: WebGLFramebuffer;
  private readonly wakeMesh: Mesh;
  private readonly particleMesh: Mesh;
  private readonly lampMesh: Mesh;
  private readonly boltMesh: Mesh;
  private readonly models = new Map<VesselId, Built>();
  private displacement: WebGLTexture[] = [];
  private surface: WebGLTexture[] = [];
  private oceanSize = 0;
  private lastSun: Vec3 = [0, 0, 0];
  private lastStrike: Strike | null = null;
  private width = 0;
  private height = 0;
  private hdr: Target | null = null;
  private multisampled: { frame: WebGLFramebuffer; color: WebGLRenderbuffer; depth: WebGLRenderbuffer } | null = null;
  private mirror: Target | null = null;
  private bloom: Target[] = [];

  constructor(canvas: HTMLCanvasElement, detail: Detail) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('This page needs WebGL2, which this browser or graphics card does not offer.');
    this.gl = gl;
    this.canvas = canvas;
    this.detail = detail;
    this.settings = SETTINGS[detail];
    // Without float targets everything still draws, but bright light is cut off at white.
    this.float = gl.getExtension('EXT_color_buffer_float') !== null;
    this.colorFormat = { format: this.float ? gl.RGBA16F : gl.RGBA8, filter: gl.LINEAR, wrap: gl.CLAMP_TO_EDGE };

    this.programs = Object.fromEntries(
      Object.entries(PROGRAMS).map(([name, [vertex, fragment]]) => [name, new Program(gl, frameGlsl + vertex, frameGlsl + fragment)]),
    ) as Record<keyof typeof PROGRAMS, Program>;
    for (const program of Object.values(this.programs)) program.check();

    this.frameBuffer = gl.createBuffer();
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.frameBuffer);
    gl.bufferData(gl.UNIFORM_BUFFER, this.frameData.byteLength, gl.DYNAMIC_DRAW);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, this.frameBuffer);

    const { half, cell, levels, sky, shadow, wake } = this.settings;
    this.empty = gl.createVertexArray();
    this.grid = new OceanGrid(gl, half, cell, levels);
    this.noise = new Target(gl, 512, 512, { format: gl.RGBA8, filter: gl.LINEAR, wrap: gl.REPEAT, levels: 10 });
    this.atmosphere = new Target(gl, 256, 128, { ...this.colorFormat, wrap: gl.REPEAT, wrapT: gl.CLAMP_TO_EDGE });
    this.skymap = new Target(gl, sky, sky / 2, { ...this.colorFormat, wrap: gl.REPEAT, wrapT: gl.CLAMP_TO_EDGE, levels: Math.log2(sky) });
    this.wakeMap = new Target(gl, wake, wake, this.colorFormat);
    this.shadowTexture = createTexture(gl, shadow, shadow, { format: gl.DEPTH_COMPONENT24, filter: gl.LINEAR, wrap: gl.CLAMP_TO_EDGE });
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    this.shadowFrame = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFrame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowTexture, 0);
    gl.drawBuffers([gl.NONE]);

    this.wakeMesh = new Mesh(gl, attributes(2, 4, 2));
    this.particleMesh = new Mesh(gl, attributes(4, 2));
    this.lampMesh = new Mesh(gl, attributes(4, 3));
    this.boltMesh = new Mesh(gl, attributes(3, 3, 1));

    gl.disable(gl.DEPTH_TEST);
    this.noise.bind();
    this.fullscreen(this.programs.noise.use());
    gl.bindTexture(gl.TEXTURE_2D, this.noise.texture);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  model(id: VesselId): Model {
    return this.built(id).model;
  }

  private built(id: VesselId): Built {
    let built = this.models.get(id);
    if (!built) {
      const model = buildModel(id);
      built = { model, meshes: model.parts.map((p) => new Mesh(this.gl, attributes(3, 3, 3, 3), p.data)) };
      this.models.set(id, built);
    }
    return built;
  }

  /** Copies the current moment of the sea to the graphics card. */
  upload(ocean: OceanEngine): void {
    const { gl, float } = this;
    const { size } = ocean;
    if (size !== this.oceanSize) {
      for (const texture of [...this.displacement, ...this.surface]) gl.deleteTexture(texture);
      // Mipmaps of half floats can only be made when half floats can be drawn.
      const options = { format: gl.RGBA16F, filter: gl.LINEAR, wrap: gl.REPEAT, levels: float ? Math.log2(size) + 1 : 1 };
      const make = (): WebGLTexture[] => Array.from({ length: CASCADES }, () => createTexture(gl, size, size, options));
      this.displacement = make();
      this.surface = make();
      const sharp = gl.getExtension('EXT_texture_filter_anisotropic');
      if (sharp && this.detail === 'high') {
        for (const texture of this.surface) {
          gl.bindTexture(gl.TEXTURE_2D, texture);
          gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 8);
        }
      }
      this.oceanSize = size;
    }
    ocean.current.forEach(({ displacement, surface }, i) => {
      for (const [texture, data] of [[this.displacement[i]!, displacement], [this.surface[i]!, surface]] as const) {
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, size, size, gl.RGBA, gl.FLOAT, data);
        if (float) gl.generateMipmap(gl.TEXTURE_2D);
      }
    });
  }

  resize(width: number, height: number): void {
    if (width === this.width && height === this.height) return;
    const { gl } = this;
    this.width = this.canvas.width = width;
    this.height = this.canvas.height = height;
    this.hdr?.dispose();
    this.mirror?.dispose();
    for (const target of this.bloom) target.dispose();
    if (this.multisampled) {
      gl.deleteFramebuffer(this.multisampled.frame);
      gl.deleteRenderbuffer(this.multisampled.color);
      gl.deleteRenderbuffer(this.multisampled.depth);
      this.multisampled = null;
    }
    const { samples } = this.settings;
    this.hdr = new Target(gl, width, height, this.colorFormat, samples === 0);
    this.mirror = new Target(gl, Math.ceil(width / 2), Math.ceil(height / 2), this.colorFormat, true);
    this.bloom = Array.from({ length: BLOOM_LEVELS }, (_, i) =>
      new Target(gl, Math.max(1, width >> (i + 1)), Math.max(1, height >> (i + 1)), this.colorFormat));
    if (samples > 0) {
      const frame = gl.createFramebuffer();
      const color = gl.createRenderbuffer();
      const depth = gl.createRenderbuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      for (const [buffer, format, attachment] of [
        [color, this.colorFormat.format, gl.COLOR_ATTACHMENT0],
        [depth, gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT],
      ] as const) {
        gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
        const most = (gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES) as Int32Array)[0] ?? 0;
        gl.renderbufferStorageMultisample(gl.RENDERBUFFER, Math.min(samples, most), format, width, height);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, attachment, gl.RENDERBUFFER, buffer);
      }
      this.multisampled = { frame, color, depth };
    }
  }

  private fullscreen(program: Program): void {
    program.use();
    this.gl.bindVertexArray(this.empty);
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 3);
  }

  private bindScene(): void {
    const { gl } = this;
    if (this.multisampled) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.multisampled.frame);
      gl.viewport(0, 0, this.width, this.height);
    } else this.hdr!.bind();
  }

  private fillFrame(s: Scene, shadow: Mat4, mirrorHeight: number): void {
    const { camera, light, ocean, vessel } = s;
    const f = this.frameData;
    f.set(camera.viewProjection, 0);
    f.set(invert(camera.viewProjection), 16);
    f.set(shadow, 32);
    const windSpeed = Math.hypot(s.wind[0], s.wind[2]);
    const spot = vessel.at(SEARCHLIGHT);
    // Ahead and down, sweeping slowly from side to side.
    const sway = 0.3 * Math.sin(s.time * 0.5);
    const beam = rotate(vessel.body.orientation, [Math.sin(sway) * 0.8, -0.56, -Math.cos(sway) * 0.8]);
    const n = Math.hypot(...beam);
    const strike = s.strike ? scale([s.strike.x, 0, s.strike.z], 1 / s.strike.distance) : [0, 0, -1];
    // Rain and spray shorten the view from some 40 km to under 2 km.
    const fog = 2.6e-5 + 9e-5 * s.storm + 5.5e-4 * s.rain;
    const rows: number[][] = [
      [...camera.eye, s.time],
      [...light.key, light.through],
      [...light.color, 0],
      [...light.cloud, light.night],
      [...light.sun, 0],
      [...strike, s.flash],
      [s.wind[0] / (windSpeed || 1), s.wind[2] / (windSpeed || 1), windSpeed, s.rain],
      [s.cover, s.storm, ...s.drift],
      [...spot, vessel.id === 'helicopter' && s.searchlight ? 2600 : 0],
      [...scale(beam, 1 / n), Math.cos(SPOT_ANGLE)],
      [ocean.hs, s.glow, s.foam, 0.0012 + 0.00042 * windSpeed],
      [this.width, this.height, s.exposure, fog],
      [...s.wake.center, 1 / s.wake.size, mirrorHeight],
      [1 / patchLength(0), 1 / patchLength(1), 1 / patchLength(2), 0.5 / ocean.size],
    ];
    rows.forEach((row, i) => f.set(row, 48 + 4 * i));
    const { gl } = this;
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.frameBuffer);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, f);
  }

  private drawVessel(program: Program, s: Scene, projection: Mat4, glass: boolean): void {
    const { model, meshes } = this.built(s.vessel.id);
    const [ox, oy, oz] = s.vessel.origin;
    const x = rotate(s.vessel.body.orientation, [1, 0, 0]);
    const y = rotate(s.vessel.body.orientation, [0, 1, 0]);
    const z = rotate(s.vessel.body.orientation, [0, 0, 1]);
    const root = new Float32Array([...x, 0, ...y, 0, ...z, 0, ox, oy, oz, 1]);
    program.matrix('uProjection', projection);
    model.parts.forEach((part, i) => {
      if ((part.alpha !== undefined) !== glass) return;
      program.matrix('uModel', part.place ? multiply(root, part.place(s.vessel, s.time)) : root);
      if (glass) program.set('uAlpha', part.alpha!);
      meshes[i]!.draw(this.gl.TRIANGLES);
    });
  }

  /** Every pass binds its own textures, since the others use the same units. */
  private paintVessel(s: Scene, projection: Mat4, clip: number, glass: boolean): void {
    const program = this.programs.vessel.use();
    program.texture('uSky', this.skymap.texture).texture('uNoise', this.noise.texture).texture('uShadowMap', this.shadowTexture);
    program.set('uClip', 0, clip, 0, 0).set('uAlpha', 1);
    this.drawVessel(program, s, projection, glass);
  }

  draw(s: Scene): void {
    const { gl, programs } = this;
    const { camera, vessel, light } = s;
    const { model } = this.built(vessel.id);

    // The light looks at a box around the vessel.
    const reach = vessel.length * 0.6;
    const middle = vessel.at([0, reach * 0.12, 0]);
    const lightView = lookAt(add(middle, scale(light.key, reach * 3)), middle, Math.abs(light.key[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0]);
    const lightProjection = multiply(orthographic(reach, reach, reach * 5), lightView);
    const toTexture = new Float32Array([0.5, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 0.5, 0, 0.5, 0.5, 0.5, 1]);
    const states = vessel.buoyancy.states;
    const level = states.reduce((a, p) => a + p.water, 0) / states.length;
    this.fillFrame(s, multiply(toTexture, lightProjection), level);

    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);

    if (Math.hypot(...light.sun.map((c, i) => c - this.lastSun[i]!)) > 1e-4) {
      this.lastSun = light.sun;
      this.atmosphere.bind();
      this.fullscreen(programs.atmosphere.use().set('uSunDir', ...light.sun).set('uSunPower', SUN_POWER));
    }
    this.skymap.bind();
    this.fullscreen(programs.skymap.use().texture('uAtmosphere', this.atmosphere.texture).texture('uNoise', this.noise.texture));
    gl.bindTexture(gl.TEXTURE_2D, this.skymap.texture);
    gl.generateMipmap(gl.TEXTURE_2D);

    this.wakeMap.bind();
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    this.wakeMesh.update(s.wake.data, s.wake.length);
    programs.wake.use();
    this.wakeMesh.draw(gl.TRIANGLES);
    gl.disable(gl.BLEND);

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFrame);
    gl.viewport(0, 0, this.settings.shadow, this.settings.shadow);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    this.drawVessel(programs.depth.use(), s, lightProjection, false);

    this.mirror!.bind();
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    this.paintVessel(s, multiply(camera.viewProjection, mirrorY(level)), level - 0.4, false);

    this.bindScene();
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    this.paintVessel(s, camera.viewProjection, -1e6, false);

    const ocean = programs.ocean.use();
    for (let i = 0; i < CASCADES; i++) {
      ocean.texture(`uDisplacement${i}`, this.displacement[i]!).texture(`uSurface${i}`, this.surface[i]!);
    }
    ocean.texture('uSky', this.skymap.texture).texture('uNoise', this.noise.texture).texture('uWakeMap', this.wakeMap.texture)
      .texture('uMirror', this.mirror!.texture).texture('uShadowMap', this.shadowTexture);
    this.grid.draw(camera.eye[0], camera.eye[2], (x, z, cell, half) => ocean.set('uLevel', x, z, cell, half));

    this.fullscreen(programs.sky.use().texture('uAtmosphere', this.atmosphere.texture).texture('uNoise', this.noise.texture));
    this.drawAir(s, model);

    if (this.multisampled) this.hdr!.resolve(this.multisampled.frame);
    this.finish();
  }

  /** Everything see-through, from far to near. */
  private drawAir(s: Scene, model: Model): void {
    const { gl, programs } = this;
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    // Premultiplied, so that zero opacity adds light.
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    if (s.strike && s.flash > 0.01) {
      if (s.strike !== this.lastStrike) {
        this.lastStrike = s.strike;
        const { segments } = s.strike;
        const out: number[] = [];
        for (let i = 0; i < segments.length; i += 6) {
          const a = [...segments.subarray(i, i + 3)];
          const b = [...segments.subarray(i + 3, i + 6)];
          const on = b.map((v, k) => 2 * v - a[k]!);
          for (const [end, side] of [[0, -1], [0, 1], [1, -1], [1, -1], [0, 1], [1, 1]] as const) out.push(...(end ? [...b, ...on] : [...a, ...b]), side);
        }
        this.boltMesh.update(new Float32Array(out), out.length);
      }
      programs.bolt.use();
      this.boltMesh.draw(gl.TRIANGLES);
    }

    this.paintVessel(s, s.camera.viewProjection, -1e6, true);

    if (s.vessel.id === 'helicopter' && s.searchlight) {
      programs.beam.use().texture('uNoise', this.noise.texture).set('uLength', Math.min(260, (s.vessel as Helicopter).clearance * 1.9 + 12));
      gl.bindVertexArray(this.empty);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    this.particleMesh.update(s.particles.data, s.particles.count * 6);
    programs.particle.use().texture('uSky', this.skymap.texture).texture('uNoise', this.noise.texture);
    this.particleMesh.draw(gl.POINTS);

    if (s.rain > 0.01) {
      programs.rain.use().texture('uSky', this.skymap.texture).set('uFall', s.wind[0] * 0.55, -12, s.wind[2] * 0.55);
      gl.bindVertexArray(this.empty);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, Math.round(this.settings.rain * s.rain));
    }

    // Lamps are as bright to the eye by night as the exposure makes them, so only their contrast drops by day.
    const power = (0.25 + 2.4 * s.light.night) * (s.cover > 0.8 ? 1.4 : 1);
    const lamps = model.lamps.flatMap((lamp) => {
      if (lamp.blink && s.time % lamp.blink > 0.18) return [];
      return [...s.vessel.at(lamp.at), lamp.size, ...scale(lamp.color, power)];
    });
    this.lampMesh.update(new Float32Array(lamps), lamps.length);
    programs.lamp.use();
    this.lampMesh.draw(gl.POINTS);

    gl.disable(gl.BLEND);
    gl.depthMask(true);
  }

  private finish(): void {
    const { gl, programs, bloom } = this;
    gl.disable(gl.DEPTH_TEST);
    let source = this.hdr!.texture;
    bloom.forEach((target, i) => {
      target.bind();
      this.fullscreen(programs.down.use().texture('uImage', source).set('uFirst', i === 0 ? 1 : 0));
      source = target.texture;
    });
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = bloom.length - 1; i > 0; i--) {
      bloom[i - 1]!.bind();
      this.fullscreen(programs.up.use().texture('uImage', bloom[i]!.texture).set('uStrength', 0.8));
    }
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    this.fullscreen(programs.final.use().texture('uImage', this.hdr!.texture).texture('uBloom', bloom[0]!.texture));
  }
}
