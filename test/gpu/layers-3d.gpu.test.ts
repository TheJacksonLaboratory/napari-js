import { afterEach, beforeEach, expect, it } from 'vitest';

import { Colormap, MultiChannelVolumeView, type Viewer } from '../../src';
import {
  SIZE,
  SOFTWARE,
  coverage,
  cubeVolume,
  describeGpu,
  disposeViewer,
  makeViewer,
  pixel,
} from './harness';

const TOL = SOFTWARE ? 6 : 4;
const C = SIZE / 2;

describeGpu('3D layers on the GPU', () => {
  let viewer: Viewer;
  beforeEach(async () => {
    viewer = await makeViewer();
  });
  afterEach(() => disposeViewer(viewer));

  /** Look straight down −z at the framed target (x right, y up). */
  const faceOn = () => {
    viewer.camera3d.azimuth = 0;
    viewer.camera3d.elevation = 0;
  };

  it('projects the maximum through a volume (MIP): a bright cube in the middle, dark corners', async () => {
    viewer.addVolume(cubeVolume(32, 6, 255), 32, 32, 32, { rendering: 'mip', colormap: 'gray' });
    faceOn();
    const px = await viewer.readDisplayedPixels();
    expect(pixel(px, C, C)[0]).toBeGreaterThan(255 - TOL);
    expect(pixel(px, 1, 1).slice(0, 3)).toEqual([0, 0, 0]);
    expect(pixel(px, SIZE - 2, SIZE - 2).slice(0, 3)).toEqual([0, 0, 0]);
    // The cube's face is ~13/32 of the framed box's side.
    const cov = coverage(px, 64);
    expect(cov).toBeGreaterThan(0.04);
    expect(cov).toBeLessThan(0.4);
    // Seen face-on, the cube is symmetric left–right and top–bottom.
    for (const d of [4, 8, 12]) {
      expect(Math.abs(pixel(px, C - d, C)[0] - pixel(px, C + d - 1, C)[0])).toBeLessThanOrEqual(
        2 * TOL,
      );
      expect(Math.abs(pixel(px, C, C - d)[0] - pixel(px, C, C + d - 1)[0])).toBeLessThanOrEqual(
        2 * TOL,
      );
    }
  });

  it('windows the projected maximum and inverts only its colour', async () => {
    const layer = viewer.addVolume(cubeVolume(32, 6, 64), 32, 32, 32, {
      rendering: 'mip',
      colormap: 'gray',
    });
    faceOn();
    expect(Math.abs(pixel(await viewer.readDisplayedPixels(), C, C)[0] - 64)).toBeLessThanOrEqual(
      TOL,
    );
    layer.invert = true;
    const px = await viewer.readDisplayedPixels();
    expect(Math.abs(pixel(px, C, C)[0] - 191)).toBeLessThanOrEqual(TOL);
    // Empty space stays empty: the projection uses the un-inverted value.
    expect(pixel(px, 1, 1).slice(0, 3)).toEqual([0, 0, 0]);
  });

  it('draws the iso-surface of a cube, shaded, inside the same footprint as its MIP', async () => {
    const data = cubeVolume(32, 6, 255);
    const layer = viewer.addVolume(data, 32, 32, 32, { rendering: 'mip', colormap: 'gray' });
    faceOn();
    const mip = coverage(await viewer.readDisplayedPixels(), 32);
    layer.rendering = 'iso';
    layer.isoThreshold = 0.5;
    const px = await viewer.readDisplayedPixels();
    expect(Math.max(...pixel(px, C, C).slice(0, 3))).toBeGreaterThan(10);
    expect(pixel(px, 1, 1).slice(0, 3)).toEqual([0, 0, 0]);
    expect(Math.abs(coverage(px, 32) - mip)).toBeLessThan(0.05);
  });

  // The outward normal is the negated density gradient, and the light comes from the eye: whichever
  // side is on screen is lit. With the normal the wrong way round it would get the ambient fifth.
  it('lights the iso-surface from the camera, whichever side it sees', async () => {
    viewer.addVolume(cubeVolume(32, 6, 255), 32, 32, 32, {
      rendering: 'iso',
      isoThreshold: 0.5,
      colormap: 'gray',
    });
    const seenFrom = async (azimuth: number, elevation = 0) => {
      viewer.camera3d.azimuth = azimuth;
      viewer.camera3d.elevation = elevation;
      return pixel(await viewer.readDisplayedPixels(), C, C)[0];
    };
    const front = await seenFrom(0);
    for (const [azimuth, elevation] of [
      [Math.PI, 0],
      [Math.PI / 2, 0],
      [0, Math.PI / 2],
      [0, -Math.PI / 2],
    ]) {
      expect(Math.abs((await seenFrom(azimuth, elevation)) - front)).toBeLessThanOrEqual(2 * TOL);
    }
    // The ambient term alone gives at most a fifth of full white.
    expect(front).toBeGreaterThan(100);
    // A face turned away from the eye is darker.
    expect(await seenFrom(0.6)).toBeLessThan(front - TOL);
  });

  /** Every value white, so that a pixel of the isosurface is its lighting alone. */
  const white = new Colormap('white', [
    { t: 0, color: [1, 1, 1] },
    { t: 1, color: [1, 1, 1] },
  ]);

  it('lights the iso-surface by world angles in a stretched volume', async () => {
    // 4:1:1 in the world, seen along (1, 0, 1): the +x and the +z face are both at 45°.
    viewer.addVolume(cubeVolume(32, 6, 255), 32, 32, 32, {
      rendering: 'iso',
      isoThreshold: 0.5,
      colormap: white,
      voxelSize: [4, 1, 1],
    });
    const cam = viewer.camera3d;
    cam.azimuth = Math.PI / 4;
    cam.elevation = 0;
    // The edge between the two faces in the middle, from far away: nearly parallel rays.
    cam.target = [4 * 6.5, 0, 6.5];
    cam.fov = 0.1;
    cam.distance = 600;
    const px = await viewer.readDisplayedPixels();
    const zFace = pixel(px, C - 5, C)[0];
    const xFace = pixel(px, C + 4, C)[0];
    const expected = 255 * (0.2 + 0.8 * Math.SQRT1_2);
    expect(Math.abs(zFace - expected)).toBeLessThanOrEqual(3 * TOL);
    expect(Math.abs(xFace - expected)).toBeLessThanOrEqual(3 * TOL);
  });

  it('lights even material without a surface of its own as facing the camera, from every side', async () => {
    const layer = viewer.addVolume(new Uint8Array(16 ** 3).fill(255), 16, 16, 16, {
      rendering: 'iso',
      isoThreshold: 0.5,
      colormap: white,
    });
    const cuts = [[], [{ position: [7.5, 7.5, 7.5], normal: [0, 0, 1] }]] as const;
    for (const planes of cuts) {
      layer.clippingPlanes = planes as unknown as typeof layer.clippingPlanes;
      for (const [azimuth, elevation] of [
        [0, 0],
        [Math.PI, 0],
        [0.7, 0.5],
        [0.7, Math.PI + 0.5],
      ]) {
        viewer.camera3d.azimuth = azimuth;
        viewer.camera3d.elevation = elevation;
        const [r] = pixel(await viewer.readDisplayedPixels(), C, C);
        expect(r).toBeGreaterThan(255 - TOL);
      }
    }
  });

  it('adds channels: a red and a green cube make yellow; a hidden channel drops out', async () => {
    const view = new MultiChannelVolumeView(viewer);
    const data = cubeVolume(32, 6, 255);
    const ch = (tint: string) => ({ data, width: 32, height: 32, depth: 32, tint });
    const layers = view.render('multichannel', [ch('#ff0000'), ch('#00ff00')], {
      rendering: 'mip',
    });
    faceOn();
    let [r, g, b] = pixel(await viewer.readDisplayedPixels(), C, C);
    expect(r).toBeGreaterThan(255 - TOL);
    expect(g).toBeGreaterThan(255 - TOL);
    expect(b).toBeLessThanOrEqual(TOL);

    view.updateChannel(1, { visible: false });
    expect(layers[1].visible).toBe(false);
    [r, g, b] = pixel(await viewer.readDisplayedPixels(), C, C);
    expect(r).toBeGreaterThan(255 - TOL);
    expect(g).toBeLessThanOrEqual(TOL);
  });

  /** A unit quad in the plane z = 0, facing +z: two triangles. */
  const quad = () => ({
    vertices: Float32Array.of(-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0),
    faces: Uint32Array.of(0, 1, 2, 0, 2, 3),
    values: Float32Array.of(1, 1, 1, 1),
  });

  it('draws a surface where its triangles are, and blends it by its opacity', async () => {
    const { vertices, faces, values } = quad();
    const layer = viewer.addSurface(vertices, faces, values, {
      colormap: 'gray',
      contrastLimits: [0, 1],
    });
    faceOn();
    let px = await viewer.readDisplayedPixels();
    const full = pixel(px, C, C)[0];
    // Face-on, the flat shading's diffuse term is ~1.
    expect(full).toBeGreaterThan(200);
    expect(coverage(px)).toBeGreaterThan(0.2);
    // The quad is framed with a margin: the corners are background.
    expect(pixel(px, 0, 0).slice(0, 3)).toEqual([0, 0, 0]);

    layer.opacity = 0.5;
    px = await viewer.readDisplayedPixels();
    expect(Math.abs(pixel(px, C, C)[0] - full / 2)).toBeLessThanOrEqual(TOL);
  });

  it('colours a surface by its per-vertex values through the colormap', async () => {
    const { vertices, faces } = quad();
    // Left edge 0, right edge 1: red rises left to right under 'gray'.
    viewer.addSurface(vertices, faces, Float32Array.of(0, 1, 1, 0), {
      colormap: 'gray',
      contrastLimits: [0, 1],
    });
    faceOn();
    const px = await viewer.readDisplayedPixels();
    const row = [16, 24, 32, 40, 48].map((x) => pixel(px, x, C)[0]);
    for (let k = 1; k < row.length; k++) expect(row[k]).toBeGreaterThan(row[k - 1]);
  });
});
