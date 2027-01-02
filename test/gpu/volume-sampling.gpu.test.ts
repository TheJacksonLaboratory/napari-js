import { afterEach, beforeEach, expect, it } from 'vitest';

import type { PixelData, Viewer } from '../../src';
import { SIZE, describeGpu, disposeViewer, makeViewer, pixel } from './harness';

/** Deep enough that one sample per voxel is more than the fixed 192 per ray there used to be. */
const [W, H, D] = [64, 64, 400];

function volume(value: (x: number, y: number, z: number) => number): Uint8Array {
  const data = new Uint8Array(W * H * D);
  for (let z = 0; z < D; z++)
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) data[x + W * (y + H * z)] = value(x, y, z);
  return data;
}

/** The darkest and brightest pixel over the middle of the picture, where the object fills it. */
function range(px: PixelData): [number, number] {
  let [lo, hi] = [255, 0];
  for (let y = SIZE / 2 - 8; y < SIZE / 2 + 8; y++) {
    for (let x = SIZE / 2 - 8; x < SIZE / 2 + 8; x++) {
      const [r] = pixel(px, x, y);
      [lo, hi] = [Math.min(lo, r), Math.max(hi, r)];
    }
  }
  return [lo, hi];
}

describeGpu('Where a volume is sampled leaves no pattern in the picture', () => {
  let viewer: Viewer;
  beforeEach(async () => {
    viewer = await makeViewer();
  });
  afterEach(() => disposeViewer(viewer));

  /** Seen at an angle: rays enter the box by several of its faces. */
  const look = () => {
    viewer.camera3d.azimuth = 0.35;
    viewer.camera3d.elevation = 0.25;
    viewer.camera3d.distance = 420;
    viewer.camera3d.fov = 0.14;
  };
  const depthAt = (x: number, y: number, z: number) =>
    z - D / 2 + 0.3 * (x - W / 2) + 0.2 * (y - H / 2);

  it('an even slope of an isosurface has one shade', async () => {
    const ramp = volume((x, y, z) => Math.max(0, Math.min(255, 128 - 12 * depthAt(x, y, z))));
    viewer.addVolume(ramp, W, H, D, { rendering: 'iso', isoThreshold: 0.5, colormap: 'gray' });
    look();
    const [lo, hi] = range(await viewer.readDisplayedPixels());
    expect(lo).toBeGreaterThan(60);
    expect(hi - lo).toBeLessThanOrEqual(6);
  });

  it('a thin bright sheet is not missed between two samples (mip)', async () => {
    const sheet = volume((x, y, z) => (Math.abs(depthAt(x, y, z)) < 0.6 ? 255 : 0));
    viewer.addVolume(sheet, W, H, D, { rendering: 'mip', colormap: 'gray' });
    look();
    const [lo] = range(await viewer.readDisplayedPixels());
    expect(lo).toBeGreaterThan(90);
  });

  /** Look straight down the slices, wide enough for the rays at the sides to lean. */
  const faceOn = (distance: number, fov: number) => {
    viewer.camera3d.azimuth = 0;
    viewer.camera3d.elevation = 0;
    viewer.camera3d.distance = distance;
    viewer.camera3d.fov = fov;
  };

  it('thick slices: a sheet across them is not missed by the rays near the side (mip)', async () => {
    const [w, h, d] = [256, 256, 32];
    const data = new Uint8Array(w * h * d);
    for (let i = 210; i < data.length; i += w) data[i] = 255; // x = 210
    viewer.addVolume(data, w, h, d, { rendering: 'mip', colormap: 'gray', voxelSize: [1, 1, 16] });
    faceOn(400, Math.PI / 4);
    const px = await viewer.readDisplayedPixels();
    for (let x = 44; x < SIZE; x++)
      expect(pixel(px, x, SIZE / 2)[0], `x = ${x}`).toBeGreaterThan(100);
  });

  it('past the budget of planes, a ray that crosses little of the box still misses nothing (mip)', async () => {
    const [w, h, d] = [256, 256, 32];
    const data = new Uint8Array(w * h * d);
    for (let i = 250; i < data.length; i += w) data[i] = 255; // x = 250, near the box's side
    // So deep that the rays at the sides would need over 1,700 planes.
    viewer.addVolume(data, w, h, d, { rendering: 'mip', colormap: 'gray', voxelSize: [1, 1, 256] });
    faceOn(4696, 0.45);
    const px = await viewer.readDisplayedPixels();
    for (let x = 50; x < 60; x++)
      expect(pixel(px, x, SIZE / 2)[0], `x = ${x}`).toBeGreaterThan(100);
  });

  it('translucent: the opacity follows the length each ray crosses', async () => {
    const [w, h, d] = [256, 256, 32];
    viewer.addVolume(new Uint8Array(w * h * d).fill(255), w, h, d, {
      rendering: 'translucent',
      colormap: 'gray',
      opacity: 0.03,
    });
    faceOn(100, Math.PI / 2);
    const px = await viewer.readDisplayedPixels();
    // White over black reads back as the opacity; the logarithm of what is let through is
    // proportional to the length.
    const density = (x: number) => {
      const lean = (x + 0.5 - SIZE / 2) / (SIZE / 2); // tan of the ray's angle: the view is 90° wide
      return -Math.log(1 - pixel(px, x, SIZE / 2)[0] / 255) / Math.hypot(1, lean);
    };
    for (const x of [4, 16, 48, 60]) {
      expect(Math.abs(density(x) / density(SIZE / 2) - 1), `x = ${x}`).toBeLessThan(0.04);
    }
    // And it is the opacity asked for: 0.03 for each 192nd of the box's diagonal.
    const parts = (d / Math.hypot(w, h, d)) * 192;
    expect(density(SIZE / 2)).toBeCloseTo(-Math.log(1 - 0.03) * parts, 1);
  });

  it('translucent: a sheet on the side of the box is weighed the same from the front and from behind', async () => {
    const [w, h, d] = [64, 64, 192];
    const data = new Uint8Array(w * h * d).fill(255, 0, w * h); // the first slice
    viewer.addVolume(data, w, h, d, { rendering: 'translucent', colormap: 'gray', opacity: 0.8 });
    // Where the samples fall on a sheet this thin changes with the distance, so look from several.
    const sides: number[][] = [[], []];
    for (let k = 0; k < 8; k++) {
      for (const side of [0, 1]) {
        faceOn(605 + k / 8, 0.05);
        viewer.camera3d.azimuth = side * Math.PI;
        sides[side].push(pixel(await viewer.readDisplayedPixels(), SIZE / 2, SIZE / 2)[0]);
      }
    }
    const [one, other] = sides.map((v) => v.reduce((x, y) => x + y) / v.length);
    // The exact values for this sheet. From behind, its dim fall-off is in front of it.
    expect(Math.abs(one - 148), JSON.stringify(sides)).toBeLessThan(5);
    expect(Math.abs(other - 170), JSON.stringify(sides)).toBeLessThan(5);
    for (const v of sides) {
      expect(Math.max(...v) - Math.min(...v), JSON.stringify(v)).toBeLessThan(25);
    }
  });
});
