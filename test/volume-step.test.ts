import { describe, expect, it } from 'vitest';

import { Camera3D } from '../src';
import { invert, multiply, scale3d, translate3d, type Vec3 } from '../src/math/mat4';
import { MAX_PLANES, MIN_PLANES, volumeStep } from '../src/visuals/volume-step';

/** The step for a `dims` volume of `voxel`-sized voxels, and the most voxels a ray moves in it. */
function measure(dims: Vec3, voxel: Vec3, camera: Camera3D) {
  const [sx, sy, sz] = dims.map((n, i) => n * voxel[i]);
  const model = multiply(scale3d(sx, sy, sz), translate3d(-0.5, -0.5, -0.5));
  const mvp = multiply(camera.viewProjection(400, 400), model);
  const inv = invert(mvp);
  const step = volumeStep(dims, mvp, inv);
  const at = (x: number, y: number, z: number) => {
    const row = (r: number) => inv[r] * x + inv[4 + r] * y + inv[8 + r] * z + inv[12 + r];
    return [0, 1, 2].map((r) => row(r) / row(3));
  };
  /** The voxels a step moves, for the ray through a point of the picture. */
  const moved = (x: number, y: number) => {
    const [from, to] = [at(x, y, 0), at(x, y, 1)];
    return Math.hypot(...to.map((v, i) => (v - from[i]) * dims[i] * step));
  };
  return { step, moved };
}

describe('volumeStep', () => {
  it('moves no ray of the picture more than a voxel, across thick slices too', () => {
    const camera = new Camera3D();
    camera.azimuth = 0;
    camera.elevation = 0;
    camera.distance = 400;
    const { moved } = measure([256, 256, 32], [1, 1, 16], camera);
    for (const x of [-1, 0, 1])
      for (const y of [-1, 0, 1]) expect(moved(x, y)).toBeLessThanOrEqual(1.001);
    expect(moved(1, 1)).toBeCloseTo(1, 3); // and no finer than that needs
  });

  it('asks for no more planes for the empty parts of the picture', () => {
    const near = new Camera3D();
    near.distance = 800;
    const far = new Camera3D();
    far.distance = 8000;
    const dims: Vec3 = [400, 400, 400];
    // From far away every ray that meets the box is almost parallel: one voxel for the middle one.
    expect(measure(dims, [1, 1, 1], far).moved(0, 0)).toBeGreaterThan(0.9);
    expect(measure(dims, [1, 1, 1], near).moved(0, 0)).toBeLessThanOrEqual(1);
  });

  it('keeps within its budget, and finite with the camera inside the box', () => {
    const camera = new Camera3D();
    camera.azimuth = 0;
    camera.elevation = 0;
    camera.distance = 10_000;
    // t over the box: its depth over the distance between the near plane and the far one.
    const planes = (n: number) =>
      n / (camera.distance * 3.95 + 1) / measure([n, n, n], [1, 1, 1], camera).step;
    expect(planes(20)).toBeCloseTo(MIN_PLANES, 0);
    expect(planes(3000)).toBeCloseTo(MAX_PLANES, 0);
    camera.distance = 5;
    const { step } = measure([300, 300, 300], [1, 1, 1], camera);
    expect(step).toBeGreaterThan(0);
    expect(step).toBeLessThanOrEqual(1);
  });
});
