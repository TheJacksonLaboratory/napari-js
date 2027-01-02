import { MAX_PLANES } from './volume-step';

// Single-pass fragment raymarch. A fullscreen quad reconstructs, per pixel, the view ray in
// volume space (via invMVP applied to near/far clip points), intersects the [0,1]^3 box, and
// marches a 3D texture. Modes: MIP, front-to-back translucent DVR, and iso-surface with a
// central-difference gradient + lambert shading. Ported from napari's volume path (docs/04).
//
// Colour follows the image pipeline — window → invert → gamma → LUT, as windowGamma() — but the
// march itself (the MIP maximum, the translucent alpha, the iso threshold) runs on the
// un-inverted windowed value. Inverting those would make the empty space around an object the
// brightest, most opaque thing in the box; inverting only the colour keeps what is drawn and
// changes how it is coloured.
//
// The 'plane' depiction (napari's) and the clipping planes work in data (voxel) coordinates, where
// voxel (i, j, k) is centred on [i, j, k]: texture coordinate × dims − 0.5. Each is a half-space
// along the ray, so it narrows the marched range [tNear, tFar] analytically rather than testing
// every sample. A plane at most one voxel thick is sampled once, where the ray crosses it.
//
// The samples lie on planes parallel to the screen, the same ones for every pixel, and not at steps
// counted from where each ray enters the box: those change direction at the box's edges (the ray
// enters by another face), and so did the pattern they leave in the picture. Where the ray enters and
// leaves are sampled too, so that no part of the box is too thin to be seen. An iso-surface is then
// located between two samples.
//
// Each drawn pixel writes a depth, as napari's (vispy's) volume does, so the surfaces and points
// drawn with it are hidden where the volume is in front of them and drawn over it where they are
// in front: MIP at its brightest sample, iso at the surface it hits, translucent at the
// opacity-weighted depth of what it composited (the depth of the colour it shows).
export const VOLUME_SHADER = /* wgsl */ `
struct U {
  invMvp : mat4x4<f32>,
  params : vec4<f32>,   // climLo, climHi (normalized 0..1), gamma, opacity
  params2 : vec4<f32>,  // renderingCode (0=mip,1=translucent,2=iso), isoThreshold, step between sample planes (in t), invert
  dims : vec4<f32>,     // width, height, depth (voxels), depiction (0 volume, 1 plane)
  plane : vec4<f32>,    // the depicted plane: unit normal (data coords), -dot(normal, position)
  plane2 : vec4<f32>,   // half thickness (voxels), clipping plane count, 0, 0
  clip : array<vec4<f32>, 6>,  // clipping planes as plane is; a sample is kept where dot(n, p) + w >= 0
  mvp : mat4x4<f32>,    // volume [0,1]^3 space → clip space: the depth a sample is written at
  extent : vec4<f32>,   // the box's world size over its longest side, 0: world angles for the lighting
};
@group(0) @binding(0) var<uniform> u : U;
@group(0) @binding(1) var volSamp : sampler;
@group(0) @binding(2) var volTex : texture_3d<f32>;
@group(0) @binding(3) var lutSamp : sampler;
@group(0) @binding(4) var lut : texture_2d<f32>;

struct VSOut {
  @builtin(position) position : vec4<f32>,
  @location(0) ndc : vec2<f32>,
};

struct FSOut {
  @location(0) color : vec4<f32>,
  @builtin(frag_depth) depth : f32,
};

// The depth buffer's value at a point in volume space.
fn depthOf(pos : vec3<f32>) -> f32 {
  let c = u.mvp * vec4<f32>(pos, 1.0);
  return clamp(c.z / c.w, 0.0, 1.0);
}

// A translucent sample's opacity is the one of this part of the box's diagonal; a shorter step counts for less.
const OPACITY_STEPS = 192.0;
// The most samples one ray takes.
const MAX_SAMPLES = ${MAX_PLANES}.0;
// Halvings of the step an iso-surface was crossed in.
const ISO_HALVINGS = 6;

@vertex
fn vs(@builtin(vertex_index) vi : u32) -> VSOut {
  var corners = array<vec2<f32>, 6>(
    vec2<f32>(-1.0, -1.0), vec2<f32>(1.0, -1.0), vec2<f32>(-1.0, 1.0),
    vec2<f32>(-1.0, 1.0), vec2<f32>(1.0, -1.0), vec2<f32>(1.0, 1.0),
  );
  let c = corners[vi];
  var out : VSOut;
  out.position = vec4<f32>(c, 0.0, 1.0);
  out.ndc = c;
  return out;
}

fn unproject(ndc : vec2<f32>, z : f32) -> vec3<f32> {
  let p = u.invMvp * vec4<f32>(ndc, z, 1.0);
  return p.xyz / p.w;
}

// The windowed sample in 0..1, BEFORE gamma: what the colour is mapped from.
fn sampleT(pos : vec3<f32>) -> f32 {
  let s = textureSampleLevel(volTex, volSamp, pos, 0.0).r;
  let lo = u.params.x;
  let hi = u.params.y;
  return clamp((s - lo) / max(hi - lo, 1e-6), 0.0, 1.0);
}

// Windowed + gamma, un-inverted: what the march projects, accumulates and thresholds.
fn sampleWindowed(pos : vec3<f32>) -> f32 {
  return pow(sampleT(pos), u.params.z);
}

// Texture space [0,1]^3 → data (voxel) coordinates.
fn toData(pos : vec3<f32>) -> vec3<f32> {
  return pos * u.dims.xyz - vec3<f32>(0.5);
}

// Narrow the ray range (x = near, y = far) to where the half-space dot(h.xyz, p) + h.w >= 0 holds;
// an empty result has x > y. ro and rd are in texture space, the half-space in data coordinates.
fn keepHalfSpace(range : vec2<f32>, ro : vec3<f32>, rd : vec3<f32>, h : vec4<f32>) -> vec2<f32> {
  let a = dot(h.xyz, toData(ro)) + h.w;
  let b = dot(h.xyz, rd * u.dims.xyz);
  if (abs(b) < 1e-9) {
    if (a < 0.0) { return vec2<f32>(1.0, 0.0); }
    return range;
  }
  let tc = -a / b;
  if (b > 0.0) { return vec2<f32>(max(range.x, tc), range.y); }
  return vec2<f32>(range.x, min(range.y, tc));
}

fn lutColor(t : f32) -> vec3<f32> {
  return textureSampleLevel(lut, lutSamp, vec2<f32>(clamp(t, 0.0, 1.0), 0.5), 0.0).rgb;
}

// Colour of a windowed sample t: invert → gamma → LUT, the order of windowGamma().
fn shade(t : f32) -> vec3<f32> {
  var x = t;
  if (u.params2.w > 0.5) { x = 1.0 - x; }
  return lutColor(pow(x, u.params.z));
}

@fragment
fn fs(in : VSOut) -> FSOut {
  let ro = unproject(in.ndc, 0.0);          // near point, volume space
  let rf = unproject(in.ndc, 1.0);          // far point
  let rd = rf - ro;

  // Intersect ray with the unit box [0,1]^3 (parameter t along rd).
  let inv = 1.0 / rd;
  let t0 = (vec3<f32>(0.0) - ro) * inv;
  let t1 = (vec3<f32>(1.0) - ro) * inv;
  let tmin = min(t0, t1);
  let tmax = max(t0, t1);
  var range = vec2<f32>(
    max(max(max(tmin.x, tmin.y), tmin.z), 0.0),
    min(min(tmax.x, tmax.y), 1.0 * min(tmax.z, 1.0e9)),
  );
  var single = false;

  for (var k = 0; k < i32(u.plane2.y); k = k + 1) {
    range = keepHalfSpace(range, ro, rd, u.clip[k]);
  }

  if (u.dims.w > 0.5) {
    let half = u.plane2.x;
    if (half > 0.5) {
      // A slab thicker than one voxel: march the part of the ray inside it.
      range = keepHalfSpace(range, ro, rd, vec4<f32>(u.plane.xyz, u.plane.w + half));
      range = keepHalfSpace(range, ro, rd, vec4<f32>(-u.plane.xyz, half - u.plane.w));
    } else {
      // One voxel thick or thinner: the plane itself, sampled once where the ray crosses it (an
      // axis-aligned plane at an integer position lands on voxel centres: exactly that slice).
      let b = dot(u.plane.xyz, rd * u.dims.xyz);
      if (abs(b) < 1e-9) { discard; }
      let tp = -(dot(u.plane.xyz, toData(ro)) + u.plane.w) / b;
      if (tp < range.x || tp > range.y) { discard; }
      range = vec2<f32>(tp, tp);
      single = true;
    }
  }
  if (range.y < range.x || (!single && range.y == range.x)) { discard; }

  let tNear = range.x;
  let tFar = range.y;
  // A given t is one plane parallel to the screen (it runs from the near plane to the far one), so
  // steps of one size in t, for the whole picture, put every pixel's samples on the same planes.
  var dt = u.params2.z; // see volumeStep()
  // Past the planes' budget they are more than a voxel apart for this ray: it is sampled between them
  // too, at even parts of the step so that the planes stay shared, as far as its own budget goes.
  // Translucent adds its samples up, so it takes two a voxel: with one, the brightness of a thin
  // structure would depend on where the planes fall on it, and change as the camera moves.
  let mode = u.params2.x;
  let translucent = mode > 0.5 && mode < 1.5;
  let moved = length(rd * u.dims.xyz) * dt * select(1.0, 2.0, translucent);
  if (!single && moved > 1.01) {
    let room = floor(MAX_SAMPLES * dt / (tFar - tNear));
    dt = dt / clamp(ceil(moved), 1.0, max(room, 1.0));
  }
  let first = floor(tNear / dt) + 1.0;
  // The planes strictly inside the range, and its two ends.
  var last = i32(max(ceil(tFar / dt) - first, 0.0)) + 1;
  if (single) { last = 0; }
  let opacity = u.params.w;
  // The voxels this ray crosses per unit of t, over the box's diagonal: its own, as a ray near the side
  // crosses more of them between two planes than one in the middle.
  let crossed = length(rd * u.dims.xyz) / length(u.dims.xyz);

  var maxT = 0.0;
  var col = vec3<f32>(0.0); // premultiplied: already weighted by acc
  var acc = 0.0;
  // Where along the ray the pixel is drawn (its depth): MIP's brightest sample, iso's hit, or
  // translucent's opacity-weighted mean (tSum / wSum).
  var tAt = tNear;
  var tSum = 0.0;
  var wSum = 0.0;

  var tPrev = tNear;
  var t = tNear;
  for (var i = 0; i <= last; i = i + 1) {
    var tNext = tFar;
    if (i < last) { tNext = min((first + f32(i)) * dt, tFar); }
    var pos = ro + rd * t;
    var tw = sampleT(pos);
    let w = pow(tw, u.params.z);

    if (mode < 0.5) {
      // MIP, on the pre-gamma value: pow is monotonic, so it is the same voxel.
      if (tw > maxT) {
        maxT = tw;
        tAt = t;
      }
    } else if (mode < 1.5) {
      // Front-to-back translucent DVR: each sample stands for half the way to the sample before it and
      // half the way to the next, so a ray weighs the volume the same from either end.
      var a = w * opacity;
      if (!single) { a = 1.0 - pow(max(1.0 - a, 1e-6), 0.5 * (tNext - tPrev) * crossed * OPACITY_STEPS); }
      let c = shade(tw);
      let weight = (1.0 - acc) * a;
      col = col + weight * c;
      tSum = tSum + weight * t;
      wSum = wSum + weight;
      acc = acc + weight;
      if (acc >= 0.99) { break; }
    } else {
      // Iso-surface: first crossing → gradient + lambert
      if (w >= u.params2.y) {
        // Where it is crossed, between the last sample and this one.
        var outside = tPrev;
        var inside = t;
        for (var k = 0; k < ISO_HALVINGS && i > 0; k = k + 1) {
          let mid = 0.5 * (outside + inside);
          if (sampleWindowed(ro + rd * mid) >= u.params2.y) { inside = mid; } else { outside = mid; }
        }
        pos = ro + rd * inside;
        tw = sampleT(pos);
        let e = 1.0 / 128.0;
        let gx = sampleWindowed(pos + vec3<f32>(e, 0.0, 0.0)) - sampleWindowed(pos - vec3<f32>(e, 0.0, 0.0));
        let gy = sampleWindowed(pos + vec3<f32>(0.0, e, 0.0)) - sampleWindowed(pos - vec3<f32>(0.0, e, 0.0));
        let gz = sampleWindowed(pos + vec3<f32>(0.0, 0.0, e)) - sampleWindowed(pos - vec3<f32>(0.0, 0.0, e));
        let g = vec3<f32>(gx, gy, gz);
        // Lit from the eye, so the side on screen is never in the dark, however the camera is turned.
        // The angle is the world's, not the unit box's: a direction scales with the box, a gradient
        // by the inverse.
        let toEye = -normalize(rd * u.extent.xyz);
        // The density gradient points into the surface: the outward normal is its negation. Inside
        // even material (a clipping plane's cut, tissue up to the box's side) there is none: the cut
        // is drawn as facing the eye.
        var n = toEye;
        if (length(g) > 1e-4) { n = -normalize(g / u.extent.xyz); }
        let lambert = max(dot(n, toEye), 0.0) * 0.8 + 0.2;
        col = shade(tw) * lambert * opacity;
        acc = opacity;
        tAt = inside;
        break;
      }
    }
    tPrev = t;
    t = tNext;
  }

  if (mode < 0.5) {
    // Emptiness is judged after gamma, as before invert existed: a large gamma that underflows
    // the brightest sample to 0 still leaves the ray empty. shade() takes the pre-gamma value
    // so invert keeps its place ahead of gamma.
    if (pow(maxT, u.params.z) <= 0.0) { discard; }
    col = shade(maxT) * opacity;
    acc = opacity;
  }
  if (acc <= 0.0) { discard; }
  if (mode >= 0.5 && mode < 1.5) { tAt = tSum / max(wSum, 1e-9); }
  var out : FSOut;
  out.color = vec4<f32>(col, acc);
  out.depth = depthOf(ro + rd * tAt);
  return out;
}
`;
