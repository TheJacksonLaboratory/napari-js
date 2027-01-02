import type { Mat4, Vec3 } from '../math/mat4';

/** The fewest and the most planes a volume's box is sampled on. */
export const MIN_PLANES = 192;
export const MAX_PLANES = 1024;

/** `m · [x, y, z, 1]`, and its w. */
function project(m: Mat4, [x, y, z]: Vec3): { p: [number, number, number]; w: number } {
  const row = (r: number) => m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r];
  const w = row(3);
  return { p: [row(0) / w, row(1) / w, row(2) / w], w };
}

/**
 * How far apart the planes a volume is sampled on are, in the shader's `t` (0 on the camera's near
 * plane, 1 on its far one; a plane of one `t` is parallel to the screen).
 *
 * Every pixel uses the same planes, so the step is the one that suits the most demanding ray: no ray
 * that can meet the box moves more than one voxel from a plane to the next. The ray
 * through the middle of the picture does not tell: across thick slices, one near the side can pass
 * several columns in the time that one takes to pass a slice. The number of planes over the box is
 * then held between {@link MIN_PLANES} and {@link MAX_PLANES}.
 *
 * Past {@link MAX_PLANES} the planes are more than a voxel apart. The shader then also samples at even
 * parts between them, where that keeps the ray within as many samples. A ray that crosses up to half
 * as many voxels inside the box always can; a longer one may step over something one voxel thin.
 *
 * `mvp` takes the volume's [0,1]³ space to clip space, `invMvp` back; `dims` is the voxel grid.
 */
export function volumeStep(dims: Vec3, mvp: Mat4, invMvp: Mat4): number {
  /** The ray through a point of the picture: from the near plane to the far one. */
  const ray = (x: number, y: number) => {
    const from = project(invMvp, [x, y, 0]).p;
    const to = project(invMvp, [x, y, 1]).p;
    return { from, dir: to.map((v, i) => v - from[i]) };
  };

  // The part of the picture the box is in, and the range of t it takes up.
  let [left, bottom, right, top] = [1, 1, -1, -1];
  let [near, far] = [1, 0];
  for (let c = 0; c < 8; c++) {
    const corner: Vec3 = [c & 1, (c >> 1) & 1, c >> 2];
    const { p, w } = project(mvp, corner);
    if (!(w > 0)) {
      // Beside or behind the eye: the box may be anywhere in the picture, from the near plane on.
      [left, bottom, right, top] = [-1, -1, 1, 1];
      near = 0;
      continue;
    }
    const { from, dir } = ray(p[0], p[1]);
    const along = dir.reduce((sum, d, i) => sum + d * (corner[i] - from[i]), 0);
    const t = along / dir.reduce((sum, d) => sum + d * d, 0);
    [near, far] = [Math.min(near, t), Math.max(far, t)];
    [left, right] = [Math.min(left, p[0]), Math.max(right, p[0])];
    [bottom, top] = [Math.min(bottom, p[1]), Math.max(top, p[1])];
  }
  const inPicture = (v: number) => Math.min(Math.max(v, -1), 1);
  const span = Math.min(far, 1) - Math.max(near, 0);

  // A ray's direction is affine in the pixel, so the fastest ray is at a corner.
  let fastest = 0;
  for (const x of [left, right]) {
    for (const y of [bottom, top]) {
      const { dir } = ray(inPicture(x), inPicture(y));
      fastest = Math.max(fastest, Math.hypot(...dir.map((d, i) => d * dims[i])));
    }
  }
  if (!(span > 0) || !(fastest > 0)) return 1 / MIN_PLANES; // out of the picture
  return span / Math.min(Math.max(span * fastest, MIN_PLANES), MAX_PLANES);
}
