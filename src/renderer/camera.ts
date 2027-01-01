import { add, approach, clamp, lookAt, multiply, normalize, perspective, rotate, scale, type Mat4, type Vec3 } from '../math';
import type { Water } from '../ocean/surface';
import type { Vessel } from '../vessels/vessel';
import type { Model } from './models';

export const VIEWS = ['chase', 'orbit', 'bridge'] as const;
export type View = (typeof VIEWS)[number];

export const NEAR = 0.4;
export const FAR = 60_000;

/** Follows a vessel from behind, circles it or looks out from its bridge. */
export class Camera {
  view: View = 'chase';
  eye: Vec3 = [0, 10, 0];
  forward: Vec3 = [0, 0, -1];
  /** Vertical field of view, degrees. */
  fov = 50;
  projection: Mat4 = new Float32Array(16);
  viewMatrix: Mat4 = new Float32Array(16);
  viewProjection: Mat4 = new Float32Array(16);
  private yaw = -0.5;
  private pitch = 0.055;
  private zoom = 1;
  private follow = 0;
  private target: Vec3 = [0, 0, 0];

  /** Starts behind the vessel again. */
  reset(vessel: Vessel, model: Model): void {
    this.follow = vessel.heading;
    this.target = this.focus(vessel, model);
    this.zoom = 1;
    this.setView(this.view, vessel);
  }

  setView(view: View, vessel: Vessel): void {
    // The orbit camera keeps its compass direction, the others turn with the vessel.
    if (view === 'orbit' && this.view !== 'orbit') this.yaw = vessel.heading + (this.view === 'bridge' ? -0.6 : this.yaw);
    else if (view === 'chase') this.yaw = -0.5;
    else if (view === 'bridge') this.yaw = 0;
    this.pitch = view === 'bridge' ? -0.04 : 0.055;
    this.view = view;
  }

  drag(dx: number, dy: number): void {
    // The scene follows the pointer.
    this.yaw -= dx * 0.005;
    const [low, high] = this.view === 'bridge' ? [-0.9, 0.7] : [-0.12, 1.45];
    this.pitch = clamp(this.pitch + dy * 0.004, low, high);
  }

  wheel(amount: number): void {
    this.zoom = clamp(this.zoom * Math.exp(amount * 0.0011), 0.35, 6);
  }

  private focus(vessel: Vessel, model: Model): Vec3 {
    const [x, y, z] = vessel.origin;
    return [x, y + model.focus, z];
  }

  update(dt: number, aspect: number, vessel: Vessel, model: Model, water: Water): void {
    let up: Vec3 = [0, 1, 0];
    // Tall screens need a wider view to fit the vessel.
    const fov = ((aspect < 1 ? this.fov * 1.25 : this.fov) * Math.PI) / 180;
    if (this.view === 'bridge') {
      this.eye = vessel.at(model.bridge);
      const c = Math.cos(this.pitch);
      const local: Vec3 = [Math.sin(this.yaw) * c, Math.sin(this.pitch), -Math.cos(this.yaw) * c];
      this.forward = rotate(vessel.body.orientation, local);
      // A helmsman's head stays a little more upright than the deck.
      up = normalize(add(scale(rotate(vessel.body.orientation, [0, 1, 0]), 0.75), [0, 0.25, 0]));
    } else {
      const wanted = this.focus(vessel, model);
      // Height follows slowly, so that the swell moves the ship and not the whole picture.
      const k = approach(vessel.length > 60 ? 0.9 : 2.2, dt);
      this.target = [wanted[0], this.target[1] + (wanted[1] - this.target[1]) * k, wanted[2]];
      let turn = vessel.heading - this.follow;
      turn -= 2 * Math.PI * Math.round(turn / (2 * Math.PI));
      this.follow += turn * approach(1.6, dt);
      const yaw = this.view === 'chase' ? this.follow + this.yaw : this.yaw;
      const c = Math.cos(this.pitch);
      // Yaw is the direction of view, so the eye sits on the other side.
      const back: Vec3 = [-Math.sin(yaw) * c, Math.sin(this.pitch), Math.cos(yaw) * c];
      this.eye = add(this.target, scale(back, model.distance * this.zoom * (aspect < 1 ? 1.35 : 1)));
      this.forward = scale(back, -1);
    }
    // Stay dry. Look around a little, since crests lean and move.
    const [x, , z] = this.eye;
    const surface = Math.max(water.height(x, z), water.height(x + 2, z), water.height(x - 2, z), water.height(x, z + 2), water.height(x, z - 2));
    this.eye[1] = Math.max(this.eye[1], surface + 1.1);

    this.projection = perspective(fov, aspect, NEAR, FAR);
    this.viewMatrix = lookAt(this.eye, add(this.eye, this.forward), up);
    this.viewProjection = multiply(this.projection, this.viewMatrix);
  }

  /** Compass direction of view in radians. */
  get bearing(): number {
    return Math.atan2(this.forward[0], -this.forward[2]);
  }
}
