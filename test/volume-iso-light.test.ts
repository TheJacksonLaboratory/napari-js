import { describe, expect, it } from 'vitest';
import { VOLUME_SHADER } from '../src/visuals/volume-shader';

describe('isosurface lighting', () => {
  it('comes from the eye along the ray, not from a fixed direction in the volume', () => {
    expect(VOLUME_SHADER).toContain('dot(n, -normalize(rd))');
    expect(VOLUME_SHADER).not.toContain('lightDir');
  });
});
