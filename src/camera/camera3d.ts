import { Emitter } from '../scene/events';
import { perspective, lookAt, multiply, type Mat4, type Vec3 } from '../math/mat4';

const EPS = 1e-3;

/**
 * How a pointer drag manipulates the 3D camera: `rotate` is a turntable (spin around the world's
 * vertical axis, tilt), `orbit` turns freely around the screen's axes, `pan` translates the target,
 * `zoom` dollies.
 */
export type CameraDragMode = 'rotate' | 'orbit' | 'pan' | 'zoom';

/**
 * Orbit camera for 3D (volume) rendering: spins around `target` at `distance`, parameterized
 * by `azimuth`/`elevation`/`roll` (radians). No angle is limited: past ±90° of elevation the camera
 * goes over the pole and sees the scene upside down. Produces a perspective view-projection. A
 * pointer drag does {@link dragMode} (turntable / free orbit / pan / dolly); the wheel always
 * dollies. Emits {@link changed} on mutation. Used when `dims.ndisplay === 3`.
 */
export class Camera3D {
  readonly changed = new Emitter<Camera3D>();

  azimuth = 0.7;
  elevation = 0.5;
  /** Turn of the camera around its line of sight; 0 keeps the world's +y vertical on screen. */
  roll = 0;
  fov = (45 * Math.PI) / 180;

  private _dragMode: CameraDragMode = 'rotate';
  private _distance = 3;
  private _target: [number, number, number] = [0, 0, 0];

  get distance(): number {
    return this._distance;
  }
  set distance(value: number) {
    this._distance = Math.max(EPS, value);
    this.changed.emit(this);
  }

  get target(): [number, number, number] {
    return [...this._target];
  }
  set target(value: Vec3) {
    this._target = [value[0], value[1], value[2]];
    this.changed.emit(this);
  }

  /** What a pointer drag does. The host UI can switch this. */
  get dragMode(): CameraDragMode {
    return this._dragMode;
  }
  /** Switching to `rotate` levels the camera ({@link roll} = 0): a turntable's axis is vertical. */
  set dragMode(mode: CameraDragMode) {
    this._dragMode = mode;
    if (mode === 'rotate' && this.roll !== 0) {
      this.roll = 0;
      this.changed.emit(this);
    }
  }

  /** Turntable rotation by deltas (radians): around the world's +y axis, and over the poles. */
  orbit(dAzimuth: number, dElevation: number): void {
    this.azimuth += dAzimuth;
    this.elevation += dElevation;
    this.changed.emit(this);
  }

  /**
   * Free rotation around the camera's OWN axes: `dYaw` around its up axis, `dPitch` around its
   * right axis (radians), as one turn around the axis between them. Signs are those of
   * {@link orbit}, which it equals for a level camera at elevation 0. The result is stored back as
   * `azimuth`/`elevation`/`roll`.
   */
  orbitFree(dYaw: number, dPitch: number): void {
    const angle = Math.hypot(dYaw, dPitch);
    if (angle === 0) return;
    const { right, up, back } = this.basis();
    // The eye moves along `dir` in the view plane: `back` and `dir` turn, their normal stays.
    const [ry, rp] = [dYaw / angle, dPitch / angle];
    const dir = combine(right, ry, up, rp);
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const newBack = normalize(combine(back, c, dir, s));
    const newDir = combine(dir, c, back, -s);
    const newUp = combine(up, 1, combine(newDir, 1, dir, -1), rp);

    this.azimuth = Math.atan2(newBack[0], newBack[2]);
    this.elevation = Math.atan2(newBack[1], Math.hypot(newBack[0], newBack[2]));
    this.roll = 0;
    const level = this.basis();
    this.roll = Math.atan2(dot(newUp, level.right), dot(newUp, level.up));
    this.changed.emit(this);
  }

  /** The world direction that is up on screen (unit length). */
  up(): [number, number, number] {
    return this.basis().up;
  }

  /** The camera's orthonormal axes in world space; `back` points from the target to the eye. */
  private basis(): { right: V3; up: V3; back: V3 } {
    const [sa, ca] = [Math.sin(this.azimuth), Math.cos(this.azimuth)];
    const [se, ce] = [Math.sin(this.elevation), Math.cos(this.elevation)];
    // Derived from the angles, not from cross products with +y: those vanish at the poles.
    const right: V3 = [ca, 0, -sa];
    const up: V3 = [-se * sa, ce, -se * ca];
    const back: V3 = [ce * sa, se, ce * ca];
    if (this.roll === 0) return { right, up, back };
    const [sr, cr] = [Math.sin(this.roll), Math.cos(this.roll)];
    return { right: combine(right, cr, up, -sr), up: combine(up, cr, right, sr), back };
  }

  zoomBy(factor: number): void {
    this.distance = this._distance * factor;
  }

  /**
   * World units spanned by one CSS pixel at the target's depth, for a viewport `viewportHeight`
   * CSS pixels tall: `2 · distance · tan(fov / 2) / viewportHeight`.
   *
   * The perspective analog of the 2D camera's `1 / zoom`, exact on the plane through the target
   * facing the camera (nearer things look bigger, farther smaller). It is what a 3D scale bar
   * needs, and what {@link pan} uses so a drag tracks the cursor. Heights below 1 are treated
   * as 1, so an unsized canvas gives a finite value.
   */
  worldPerPixel(viewportHeight: number): number {
    return (2 * this._distance * Math.tan(this.fov / 2)) / Math.max(viewportHeight, 1);
  }

  /**
   * Pan the target in the camera's view plane by screen-pixel deltas (drag). `viewportHeight`
   * sets the world-per-pixel scale at the target depth ({@link worldPerPixel}) so panning
   * tracks the cursor.
   */
  pan(dxScreen: number, dyScreen: number, viewportHeight: number): void {
    const worldPerPx = this.worldPerPixel(viewportHeight);
    const { right: r, up: u } = this.basis();
    // Drag right → content right (target left); drag down → content down (target up).
    const sx = -dxScreen * worldPerPx;
    const sy = dyScreen * worldPerPx;
    this._target = [
      this._target[0] + r[0] * sx + u[0] * sy,
      this._target[1] + r[1] * sx + u[1] * sy,
      this._target[2] + r[2] * sx + u[2] * sy,
    ];
    this.changed.emit(this);
  }

  /** Eye position in world space. */
  eye(): [number, number, number] {
    const ce = Math.cos(this.elevation);
    return [
      this._target[0] + this._distance * ce * Math.sin(this.azimuth),
      this._target[1] + this._distance * Math.sin(this.elevation),
      this._target[2] + this._distance * ce * Math.cos(this.azimuth),
    ];
  }

  /** Perspective view-projection for a `vw`×`vh` viewport. */
  viewProjection(vw: number, vh: number): Mat4 {
    const aspect = vh > 0 ? vw / vh : 1;
    const near = Math.max(EPS, this._distance * 0.05);
    const far = this._distance * 4 + 1;
    const proj = perspective(this.fov, aspect, near, far);
    const view = lookAt(this.eye(), this._target, this.up());
    return multiply(proj, view);
  }

  /** Frame a `[w,h,d]` volume centered at the origin. */
  frame(w: number, h: number, d: number): void {
    this._target = [0, 0, 0];
    this.distance = Math.max(w, h, d) * 1.8;
  }
}

type V3 = [number, number, number];
/** `a · s + b · t`. */
function combine(a: V3, s: number, b: V3, t: number): V3 {
  return [a[0] * s + b[0] * t, a[1] * s + b[1] * t, a[2] * s + b[2] * t];
}
function dot(a: V3, b: V3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
function normalize(a: V3): V3 {
  const len = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / len, a[1] / len, a[2] / len];
}
