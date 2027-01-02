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
});
