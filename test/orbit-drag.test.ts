import { describe, it, expect, vi } from 'vitest';
import { attachOrbitControls } from '../src/camera/controls3d';
import { Camera3D } from '../src/camera/camera3d';
import { projectPoint } from '../src/picking/project';

/** A camera with drag controls on a canvas stand-in; `drag` runs one press-move-release. */
function setup() {
  const listeners = new Map<string, (e: unknown) => void>();
  const canvas = {
    addEventListener: (type: string, fn: (e: unknown) => void) => listeners.set(type, fn),
    removeEventListener: (type: string) => listeners.delete(type),
    setPointerCapture: () => {},
    hasPointerCapture: () => false,
    clientHeight: 600,
  } as unknown as HTMLCanvasElement;
  const camera = new Camera3D();
  attachOrbitControls(canvas, camera);
  const fire = (type: string, x: number, y: number): void =>
    listeners.get(type)?.({ clientX: x, clientY: y, pointerId: 1 });
  const drag = (...moves: [number, number][]): void => {
    fire('pointerdown', 0, 0);
    for (const [x, y] of moves) fire('pointermove', x, y);
    fire('pointerup', 0, 0);
  };
  return { camera, drag };
}

describe('3D drag modes', () => {
  it('rotate is the turntable, orbit turns freely', () => {
    const { camera, drag } = setup();
    const orbit = vi.spyOn(camera, 'orbit');
    const free = vi.spyOn(camera, 'orbitFree');
    drag([10, 5]);
    expect(orbit).toHaveBeenCalledTimes(1);
    expect(free).not.toHaveBeenCalled();
    camera.dragMode = 'orbit';
    drag([10, 5]);
    expect(orbit).toHaveBeenCalledTimes(1);
    expect(free).toHaveBeenCalledTimes(1);
  });

  it('a vertical drag turns the scene all the way over, in both modes', () => {
    for (const mode of ['rotate', 'orbit'] as const) {
      const { camera, drag } = setup();
      camera.azimuth = 0;
      camera.elevation = 0;
      camera.dragMode = mode;
      drag([0, 157], [0, 314]); // ~180 degrees
      expect(camera.eye()[2]).toBeCloseTo(-camera.distance, 3);
      expect(camera.up()[1]).toBeCloseTo(-1, 3);
    }
  });

  it('the near side follows a horizontal drag, upside down too', () => {
    for (const elevation of [0.3, Math.PI - 0.3]) {
      const { camera, drag } = setup();
      camera.elevation = elevation;
      const near = camera.eye().map((v) => v * 0.2) as [number, number, number];
      drag([20, 0]);
      expect(projectPoint(camera.viewProjection(800, 600), near, 800, 600).x).toBeGreaterThan(400);
    }
  });

  it('keeps the direction of a horizontal drag through the pole', () => {
    const { camera, drag } = setup();
    camera.azimuth = 0;
    camera.elevation = 0;
    drag([0, -200], [10, -200]); // over the pole, then sideways in the same drag
    expect(Math.cos(camera.elevation)).toBeLessThan(0);
    expect(camera.azimuth).toBeCloseTo(-0.1, 9);
  });
});
