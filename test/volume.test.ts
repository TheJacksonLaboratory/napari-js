import { describe, it, expect } from 'vitest';
import { Camera3D } from '../src/camera/camera3d';
import { VolumeLayer } from '../src/layers/volume-layer';
import { projectPoint } from '../src/picking/project';

describe('Camera3D', () => {
  it('places the eye along +z at azimuth/elevation 0', () => {
    const c = new Camera3D();
    c.azimuth = 0;
    c.elevation = 0;
    c.distance = 10;
    const [x, y, z] = c.eye();
    expect(x).toBeCloseTo(0, 5);
    expect(y).toBeCloseTo(0, 5);
    expect(z).toBeCloseTo(10, 5);
  });

  it('tilts over the poles with no limit, without a jump in the view', () => {
    const c = new Camera3D();
    c.elevation = 0;
    let prev = c.viewProjection(800, 600);
    for (let i = 0; i < 700; i++) {
      c.orbit(0, 0.01); // more than a full turn
      const next = c.viewProjection(800, 600);
      for (let k = 0; k < 16; k++) expect(Math.abs(next[k] - prev[k])).toBeLessThan(0.1);
      prev = next;
    }
    expect(c.elevation).toBeCloseTo(7, 6);
  });

  it('keeps a finite view exactly at the poles', () => {
    for (const elevation of [Math.PI / 2, -Math.PI / 2]) {
      const c = new Camera3D();
      c.elevation = elevation;
      expect(c.viewProjection(800, 600).every(Number.isFinite)).toBe(true);
      c.pan(10, 10, 600);
      expect(c.target.every(Number.isFinite)).toBe(true);
    }
  });

  it('emits changed on orbit/zoom and frames a volume', () => {
    const c = new Camera3D();
    let n = 0;
    c.changed.connect(() => n++);
    c.orbit(0.1, 0.1);
    c.zoomBy(1.2);
    expect(n).toBe(2);
    c.frame(2, 4, 8);
    expect(c.distance).toBeCloseTo(8 * 1.8, 5);
    expect(c.target).toEqual([0, 0, 0]);
  });

  it('keeps distance strictly positive', () => {
    const c = new Camera3D();
    c.distance = -2;
    expect(c.distance).toBeGreaterThan(0);
  });

  it('defaults dragMode to rotate and lets it be switched', () => {
    const c = new Camera3D();
    expect(c.dragMode).toBe('rotate');
    c.dragMode = 'pan';
    expect(c.dragMode).toBe('pan');
  });

  it('pan moves the target in the view plane and emits changed', () => {
    const c = new Camera3D();
    c.azimuth = 0;
    c.elevation = 0;
    c.distance = 10; // eye on +z, looking -z
    let n = 0;
    c.changed.connect(() => n++);
    const before = c.target;
    c.pan(100, 0, 600); // horizontal drag → target shifts along x
    const after = c.target;
    expect(after[0]).not.toBeCloseTo(before[0], 3);
    expect(n).toBe(1);
  });
});

describe('Camera3D.orbitFree', () => {
  const dot = (a: number[], b: number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const close = (a: number[], b: number[], digits = 9): void =>
    a.forEach((v, i) => expect(v).toBeCloseTo(b[i], digits));
  /** A camera at distance 1 from the origin, so `eye()` is its back axis. */
  const camera = (azimuth: number, elevation: number, roll = 0): Camera3D => {
    const c = new Camera3D();
    c.distance = 1;
    Object.assign(c, { azimuth, elevation, roll });
    return c;
  };

  it('is the turntable for a level camera at elevation 0', () => {
    for (const [yaw, pitch] of [
      [0.3, 0],
      [0, 0.3],
    ]) {
      const free = camera(0.7, 0);
      const table = camera(0.7, 0);
      free.orbitFree(yaw, pitch);
      table.orbit(yaw, pitch);
      close(free.eye(), table.eye());
      close(free.up(), table.up());
    }
  });

  it('turns around the camera’s own up axis, where the turntable keeps the world’s', () => {
    const free = camera(0.7, 0.9);
    const up = free.up();
    free.orbitFree(0.5, 0);
    close(free.up(), up); // its own up axis is the axis of the turn
    expect(free.roll).not.toBeCloseTo(0, 2);

    const table = camera(0.7, 0.9);
    table.orbit(0.5, 0);
    expect(table.roll).toBe(0);
    expect(table.elevation).toBe(0.9);
  });

  it('turns by the drag’s angle at any pose, the poles included', () => {
    for (const [az, el, roll] of [
      [0.7, 0.5, 0],
      [2, Math.PI / 2, 0],
      [-1, -Math.PI / 2, 1.2],
      [0.4, 2.5, -2],
      [3, -0.3, 3],
    ]) {
      const c = camera(az, el, roll);
      const before = c.eye();
      c.orbitFree(0.03, 0.04);
      expect(Math.acos(dot(before, c.eye()))).toBeCloseTo(0.05, 6);
      expect(dot(c.eye(), c.up())).toBeCloseTo(0, 9);
    }
  });

  it('comes back after a full turn, and is undone by the opposite drag', () => {
    const c = camera(0.7, 0.5, 0.3);
    const [eye, up] = [c.eye(), c.up()];
    for (let i = 0; i < 100; i++) c.orbitFree((0.6 * 2 * Math.PI) / 100, (0.8 * 2 * Math.PI) / 100);
    close(c.eye(), eye, 6);
    close(c.up(), up, 6);
    c.orbitFree(0.4, -0.7);
    c.orbitFree(-0.4, 0.7);
    close(c.eye(), eye, 6);
    close(c.up(), up, 6);
  });

  it('emits once per turn, and not for none', () => {
    const c = new Camera3D();
    let n = 0;
    c.changed.connect(() => n++);
    c.orbitFree(0, 0);
    expect(n).toBe(0);
    c.orbitFree(0.1, 0.1);
    expect(n).toBe(1);
  });

  it('pans along the rolled screen axes', () => {
    const c = camera(0, 0, 0.8);
    const { target } = c;
    const mvp = c.viewProjection(800, 600);
    c.pan(30, -20, 600);
    const moved = c.target;
    // The point that was at the centre is now 30 px right, 20 px up.
    const p = projectPoint(c.viewProjection(800, 600), target, 800, 600);
    expect(p.x).toBeCloseTo(430, 3);
    expect(p.y).toBeCloseTo(280, 3);
    expect(moved).not.toEqual(target);
    expect(projectPoint(mvp, target, 800, 600).x).toBeCloseTo(400, 3);
  });

  it('is levelled by the switch to the turntable only', () => {
    const c = camera(0.7, 0.5, 0.8);
    let n = 0;
    c.changed.connect(() => n++);
    c.dragMode = 'orbit';
    c.dragMode = 'pan';
    expect(c.roll).toBe(0.8);
    expect(n).toBe(0);
    c.dragMode = 'rotate';
    expect(c.roll).toBe(0);
    expect(n).toBe(1);
  });
});

describe('Camera3D.worldPerPixel', () => {
  it('is 2 · distance · tan(fov / 2) / viewportHeight', () => {
    const c = new Camera3D();
    c.distance = 10;
    c.fov = Math.PI / 2; // tan(45°) = 1
    expect(c.worldPerPixel(500)).toBeCloseTo(0.04, 12);
    c.distance = 20;
    expect(c.worldPerPixel(500)).toBeCloseTo(0.08, 12); // linear in distance
    expect(c.worldPerPixel(1000)).toBeCloseTo(0.04, 12); // inverse in height
  });

  it('treats an unsized viewport as 1 px tall rather than dividing by zero', () => {
    const c = new Camera3D();
    expect(c.worldPerPixel(0)).toBe(c.worldPerPixel(1));
    expect(Number.isFinite(c.worldPerPixel(-5))).toBe(true);
  });

  it('is exactly one pixel on screen at the target depth', () => {
    // The property a scale bar relies on: a step of worldPerPixel(h) in the plane through the
    // target, facing the camera, projects to 1 px, on either screen axis.
    const c = new Camera3D();
    c.azimuth = 0;
    c.elevation = 0;
    c.distance = 7;
    c.target = [1, 2, 3];
    const [vw, vh] = [800, 600];
    const step = c.worldPerPixel(vh) * 50;
    const mvp = c.viewProjection(vw, vh);
    const o = projectPoint(mvp, [1, 2, 3], vw, vh);
    const right = projectPoint(mvp, [1 + step, 2, 3], vw, vh);
    const up = projectPoint(mvp, [1, 2 + step, 3], vw, vh);
    expect(right.x - o.x).toBeCloseTo(50, 4); // f32 matrices
    expect(o.y - up.y).toBeCloseTo(50, 4);
  });

  it('is what pan moves by, so pan is unchanged', () => {
    // Pinned against the formula pan inlined before worldPerPixel existed.
    const c = new Camera3D();
    c.azimuth = 0;
    c.elevation = 0;
    c.distance = 10; // eye on +z: right = +x, up = +y
    const old = (2 * 10 * Math.tan(c.fov / 2)) / 600;
    c.pan(100, -40, 600);
    const [x, y, z] = c.target;
    expect(x).toBeCloseTo(-100 * old, 12); // drag right → target left
    expect(y).toBeCloseTo(-40 * old, 12); // drag up → target down
    expect(z).toBeCloseTo(0, 12);

    // At an arbitrary pose the step is still |drag| · worldPerPixel, in the view plane.
    const d = new Camera3D();
    d.azimuth = 1.1;
    d.elevation = -0.4;
    d.distance = 3.5;
    const wpp = d.worldPerPixel(480);
    d.pan(30, 40, 480);
    expect(Math.hypot(...d.target)).toBeCloseTo(50 * wpp, 12);
  });
});

describe('VolumeLayer', () => {
  it('validates data size', () => {
    expect(() => new VolumeLayer(new Uint8Array(7), 2, 2, 2)).toThrow();
    expect(() => new VolumeLayer(new Uint8Array(8), 2, 2, 2)).not.toThrow();
  });

  it('maps rendering modes to codes', () => {
    const v = new VolumeLayer(new Uint8Array(8), 2, 2, 2, { rendering: 'mip' });
    expect(v.renderingCode()).toBe(0);
    v.rendering = 'translucent';
    expect(v.renderingCode()).toBe(1);
    v.rendering = 'iso';
    expect(v.renderingCode()).toBe(2);
  });

  it('bumps colormapVersion and emits on colormap change', () => {
    const v = new VolumeLayer(new Uint8Array(8), 2, 2, 2);
    let n = 0;
    v.changed.connect(() => n++);
    const before = v.colormapVersion;
    v.colormap = 'gray';
    expect(v.colormapVersion).toBe(before + 1);
    expect(n).toBe(1);
  });

  it('defaults voxelSize to [1,1,1] and copies a provided value', () => {
    expect(new VolumeLayer(new Uint8Array(8), 2, 2, 2).voxelSize).toEqual([1, 1, 1]);
    const v = new VolumeLayer(new Uint8Array(8), 2, 2, 2, { voxelSize: [0.25, 0.25, 4] });
    expect(v.voxelSize).toEqual([0.25, 0.25, 4]);
    // Anisotropic voxelSize scales the box: a downsampled-XY / full-Z stack keeps its proportions
    // regardless of the sampled voxel counts (16*0.25 : 8*0.25 : 4*4 = 4 : 2 : 16).
    const w = new VolumeLayer(new Uint8Array(16 * 8 * 4), 16, 8, 4, { voxelSize: [0.25, 0.25, 4] });
    const box = [w.width * w.voxelSize[0], w.height * w.voxelSize[1], w.depth * w.voxelSize[2]];
    expect(box).toEqual([4, 2, 16]);
  });

  it('bumps geometryVersion and emits when voxelSize changes (live Z-height)', () => {
    const v = new VolumeLayer(new Uint8Array(8), 2, 2, 2);
    let n = 0;
    v.changed.connect(() => n++);
    const before = v.geometryVersion;
    v.voxelSize = [1, 1, 3];
    expect(v.voxelSize).toEqual([1, 1, 3]);
    expect(v.geometryVersion).toBe(before + 1);
    expect(n).toBe(1);
  });
});
