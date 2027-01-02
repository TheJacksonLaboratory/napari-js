# Changelog

All notable changes to napari-js are documented here. The format roughly follows
[Keep a Changelog](https://keepachangelog.com/); versions follow [SemVer](https://semver.org/).

## [Unreleased]

## [0.21.2]

Volumes are sampled evenly, so their look no longer changes along the edges of their box.

### Fixed

- A volume's look changed along the edges of its box, as if the axes drawn there altered it: rays were sampled
  from where they enter the box. They are now sampled on planes parallel to the screen, at most one voxel
  apart for any ray (in very large volumes a long ray may be sampled more coarsely; every ray had 192
  samples), and an isosurface is located between two samples, which also removes the wood-grain pattern on it.
  An isosurface is drawn in the colour of its threshold, a little darker than before. `translucent` opacity
  now depends on how much of the volume a ray crosses, with two samples a voxel.
- `translucent` volumes were drawn too dark: their colour was multiplied by their opacity twice.

## [0.21.1]

Isosurfaces are lit from the camera, so they can be seen from every side.

### Changed

- **The isosurface is lit from the camera** (`VolumeLayer` with `rendering: 'iso'`). Its light had one
  fixed direction in the volume, so the surface was almost black seen from the other side.
  The angle is the world's, so a stretched volume (`voxelSize`) is shaded right, and a cut through even
  material, which has no surface of its own, is fully lit.

## [0.21.0]

3D scenes can be turned freely around the screen's axes, and tilted all the way over: neither 3D
rotation has a vertical limit any more.

### Added

- **Free 3D rotation: the `'orbit'` drag mode.** `setCameraDragMode('orbit')` turns the scene around
  the screen's own axes, in any direction, where `'rotate'` (the default) stays a turntable around
  the world's vertical axis. `CameraDragMode` gains `'orbit'`.
- **`Camera3D.orbitFree(dYaw, dPitch)`, `Camera3D.roll` and `Camera3D.up()`**: free rotation from
  code, the camera's turn around its line of sight, and the world direction that is up on screen.
  `pan` follows a rolled camera.

### Changed

- **`Camera3D.elevation` can take any value**, no longer only within ±90°. Code that builds its own
  view matrix must take `Camera3D.up()`, not +y, as up.
- **Setting `Camera3D.dragMode` to `'rotate'` levels a rolled camera** (`roll = 0`) and emits
  `changed`: a turntable's axis is vertical.

### Fixed

- **3D rotation has no vertical limit.** `Camera3D.orbit` clamped the elevation to ±90°, so a volume
  could be spun endlessly but never turned over. It now goes over the poles, without a jump. A
  turntable drag that starts upside down still moves the near side with the pointer horizontally.

## [0.20.1]

A zoomed tiled image keeps every channel at the best resolution already loaded while its tiles
load, and stops fetching the tiles the view has left.

### Fixed

- **A tiled image keeps the best resolution at hand while tiles load, for every layer.** Zooming in
  dropped every tile still loading to the COARSEST level, and an additive layer (each channel of a
  multichannel image but the first) drew nothing at all until its own tiles arrived: one channel,
  blocky, then the others popping in. Each missing tile is now filled from the tiles already loaded
  at other levels: the next finer level when it covers the tile (zooming out), else the nearest
  coarser one (zooming in), else whatever finer tiles are loaded. Each fallback is clipped to its
  tile, so every point is drawn once and additive layers do not double up. The coarsest level is
  always fetched for the view, so there is always something to fall back to. The plan is a pure,
  exported function, `planTiles` (with `tileRect`, `TileRef`, `TileDraw`, `TilePlan`).
- **A tiled image aborts the tile fetches the view has left.** `TiledImageVisual` passes an
  `AbortSignal` to `TiledSource.fetchTile` and aborts it once the tile is no longer wanted (another
  level, panned away, another z), so zooming through several levels no longer queues their tiles
  ahead of the ones on screen. A source that ignores the signal still works: its late answer is
  dropped.

### Changed

- **The image shader takes the part of the texture to draw (`uvRect`).** Its uniform block grows
  from 28 to 32 floats (internal to the image visuals). A tiled fallback draws part of a coarser
  tile; a whole image or tile draws all of it, as before.

## [0.20.0]

Markers stay visible at any zoom, drawn and picked at a floor in screen pixels, and a surface can be
stretched per axis on the GPU, so stretching a view's Z re-uploads no mesh.

### Added

- **`SurfaceLayer.scale3d`: a per-axis scale of a mesh, applied on the GPU.** As
  `Points3DLayer.scale3d`, the surface is drawn, bounded and picked at `vertices × scale3d` (the
  scale is a uniform the vertex shader multiplies in; `pick` maps the ray into the vertices' frame
  and the hit point back), so stretching a view's Z by dragging no longer rewrites and re-uploads
  every region surface's vertices. `transformVersion` moves with it, `dataVersion` does not.
  Picking uses a unit ray in the vertices' frame (distances converted back), so a small mesh scaled
  up is hit as the same mesh with the scale baked in. Bounds come from the vertices' extent, cached
  per `dataVersion`, so a scale change re-bounds in constant time (the translucent draw order asks
  every frame). Clipping planes stay in the vertices' own coordinates. Default `[1, 1, 1]`: unchanged.
- **`PointsLayer.minScreenSize`: markers never drawn smaller than a number of canvas pixels.** A
  marker's size is in data units, so zoomed out over a large slide (a Cytos plate, a Xenium
  section) every cell fell below a pixel and the field vanished. With `minScreenSize` set, the
  shader draws each marker at `max(size, minScreenSize / (zoom × scale))`: its data size when it
  is big enough on screen, the floor otherwise. A uniform (`minSizeAt(zoom)`, packed as the fourth
  points parameter), so zooming does not rebuild the instances. `pick()` takes the camera's `zoom`
  (`PointsPickOptions.zoom`) to hit a marker at the size it is drawn, floor included; a caller's
  `radiusAt` still wins. Default 0: unchanged.

## [0.19.0]

Filled shapes that are not star-convex fill exactly, and a 3D point cloud can be stretched per axis
on the GPU.

### Added

- **`Points3DLayer.scale3d`** (option + setter): a per-axis scale of the positions about the world
  origin, applied on the GPU as the points' model matrix. It is for stretching a cloud live, such
  as a thin tissue section's z, which at its true proportions is a flat sheet. Changing it re-uploads
  nothing, where rewriting `positions` would re-upload the whole cloud on every pointer move. A
  volume centred on the origin stretches the same way through its `voxelSize`, so the two stay
  aligned. `bounds()` and `PointPicker` follow it: a `transformVersion` clock makes the picker
  re-project. `scaledViewProjection(vp, scale)` is the matrix the points are drawn and picked with.
  (Not `Layer.scale`, the 2D layers' data → world scale.)

### Fixed

- **Filled shapes that are not star-convex are ear-clipped, not fanned.** `ringsToFan` fanned a
  ring with no point that sees all of it (a spread cell traced around its mask, a lobed region)
  from its vertex mean, so the fan overlapped itself and spilled out of the ring: at a translucent
  fill, streaks across the neighbouring cells (86% of a Cytos HeLa well's cells). Such a ring is now
  triangulated by ear clipping (`earClipRing`, exported): n − 2 triangles inside it, padded with
  two empty ones so a ring still takes 3n vertices. A ring that crosses itself is still drawn.
  Star-convex rings keep their fan.

## [0.18.0]

Blendings without depth in 3D, as napari's: a volume can let the surfaces inside it show through
it (OCT layer boundaries in its bright bands), and additive channels no longer write depth.

### Added

- **`'translucent_no_depth'` blending** (napari's), and blendings without depth in 3D. Only
  `'opaque'` and `'translucent'` take part in depth, as napari's (vispy's) presets:
  `'translucent_no_depth'` blends as `'translucent'`, and it, `'additive'` and `'minimum'` are
  neither hidden by depth nor write it (`blendingUsesDepth`). A volume of one of them hides no
  surface inside it: layer boundaries traced inside the bright bands of an OCT volume, which a
  `'translucent'` volume's depth (its brightest sample) speckles or hides, show through it whole.
  An `'additive'` multichannel volume no longer writes depth (nor raymarches its depth a second
  time). A surface or a 3D point of one of them is drawn over what is in front of it, and writes no
  depth over what is drawn after it.

### Changed

- **`'additive'` and `'minimum'` layers take no part in depth in 3D**, as napari's presets: an
  additive volume, surface or 3D point is no longer hidden by geometry in front of it, nor hides
  what is drawn after it. Use `'translucent'` for a layer that should.

### Fixed

- **A volume after a layer that writes no depth keeps its single draw.** Surfaces and 3D points
  report `writesDepth` to the renderer, so a volume drawn after a depthless surface no longer
  raymarches a second time for its depth.

## [0.17.0]

Region surfaces drawn with a volume, and with each other, by depth: a surface behind what the
volume shows is hidden by it, and a translucent surface shows its near side over its far side
from every angle.

### Fixed

- **A translucent surface shows its near side over its far side, from every side.** It was drawn in
  one pass, both faces of every triangle, writing no depth, so its layers blended in the mesh's
  triangle order: from some sides its far part (drawn later) covered its near part and looked the
  less transparent of the two. A filled translucent surface is now drawn by its nearest layer: its
  depth alone into a depth texture of its own, then its colour where it is that layer, blended over
  what is behind it. It still writes no depth to the scene, so a translucent surface inside another
  (a region inside its parent) shows through it. It keeps its place in the far-to-near order of
  the translucent surfaces (wireframes included), and a fully transparent part of it (vertex
  alpha 0) is not its nearest layer: the mesh behind it shows.

- **A volume and the surfaces inside it are drawn by depth.** The volume, a full-screen raymarch,
  wrote no depth, so every surface drawn with it (a region's reconstruction, a slice plane) showed
  over it from every side: a region behind the cerebellum still showed through it. Each pixel of
  the volume now writes the depth of what it shows, as napari's (vispy's) does: MIP at its
  brightest sample, iso at the surface it hits, translucent at the opacity-weighted depth of what it
  composited. A surface or point behind that is hidden; one in front is drawn over the volume.
  Volumes' colours are still not depth-tested against each other, so added channels stay whole; the
  depth kept is the nearest of them, whatever order the channels are drawn in.

### Changed

- **3D draw cost.** A filled translucent surface takes two render passes of its own (its depth,
  then its colour), and a volume drawn over depth already written (a second channel, opaque
  geometry) raymarches twice (its colour, then its depth). One volume on its own is one draw, as
  before.
- `VOLUME_UNIFORM_FLOATS` is 76 (the volume uniforms gain the clip matrix `mvp`).

## [0.16.0]

The 3D APIs the sci-image-visualizer volume split view needed, so it carries none of its own:
surface picking, meshes from voxel masks (`surfaceNets`), a volume's plane depiction and clipping
planes on volumes and surfaces, an orthogonal `SlicePlanesWidget`, solid and per-vertex surface
colours and in-place `setData` — and real-GPU tests (`npm run test:gpu`) run in CI on SwiftShader.

### Added

- **Plane depiction on `VolumeLayer`** (napari's `depiction` / `plane`). `depiction: 'volume' |
'plane'` and `plane: { position, normal, thickness? }`, in data (voxel) coordinates (voxel
  `(i, j, k)` centred on `[i, j, k]`), as an option and a live setter. A plane one voxel thick or
  thinner is sampled once where each ray crosses it, so an axis-aligned plane at an integer position
  shows exactly that slice; a thicker one marches its slab under the current rendering mode. Only
  uniforms change: the volume texture is not uploaded again. `MultiChannelVolumeView` carries both
  through its render options and `setDepiction` / `setPlane`. `volumePlaneSlice` is the CPU
  reference for what an axis-aligned plane shows, with `planeSlabContains`, `halfSpace` and
  `clipRayRange`.

- **Clipping planes** (napari's `experimental_clipping_planes`). `ClippingPlane` (`position`,
  `normal`, `enabled`) in data coordinates keeps `dot(p − position, normal) ≥ 0`; up to
  `MAX_CLIPPING_PLANES` per layer, `insideClippingPlanes` the CPU reference.
  - `VolumeLayer.clippingPlanes`: each plane narrows the marched ray range analytically (what is
    left keeps its full step count), under every rendering mode and a `'plane'` depiction;
    `MultiChannelVolumeView.setClippingPlanes` sets them on every channel; `clipRayRangeByPlanes`
    is the CPU reference.
  - `SurfaceLayer.clippingPlanes`, in the mesh's vertex coordinates, cut fragments in the shader.
  - Moving a plane re-uploads nothing.

- **Surface picking.** `viewer.canvasRay(x, y)` is the world ray under a canvas point;
  `viewer.pickSurface(x, y, { pickable })` the nearest visible surface hit
  `{ layer, face, point, distance }`, skipping clipped-away parts and anything beyond the far plane
  (a `screenRay` carries its `length`); surfaces only: a volume in front does not hide one.
  `SurfaceLayer.pick(ray)` the same for one layer. The helpers are exported: `screenRay`,
  `rayHitBox`, `rayHitTriangles` (Möller–Trumbore) and `invertMat4`. On `ViewerBase`, so
  `HeadlessViewer` picks too.

- **Solid and per-vertex surface colours.** `SurfaceLayer` takes `color` (a CSS colour or RGBA) and
  `vertexColors` (packed RGBA, length 4N), which win over `values` + `colormap` in that order;
  `colorMode` says which applies and `colorAt(i)` is the CPU reference. `color` is a uniform, so
  recolouring re-uploads nothing; `vertexColors` re-uploads only the colours. `values` is optional.

- **`SurfaceLayer.setData(vertices, faces, values?)`** replaces the mesh in place: the layer keeps
  its id, style and place in the list, `dataVersion` moves and the visual re-uploads its buffers on
  the next frame (a buffer is replaced only when outgrown). No remove + re-add to change a mesh.

- **`surfaceNets`, `labelsToMeshes` and `smoothMesh` in `napari-js/geometry`** (napari's
  `marching_cubes` → `add_surface`). `surfaceNets(mask, [nx, ny, nz], { voxelSize, origin, level })`
  meshes a voxel mask's boundary by surface nets: closed even at the volume's edge, wound outward,
  voxel `i` centred on `i` (as `VolumeLayer`'s planes), ready for `addSurface`. `labelsToMeshes`
  gives one mesh per label, each over its own bounding box. `smoothMesh(mesh, { iterations, lambda,
mu })` is Laplacian smoothing, or Taubin with `mu` (keeps the volume). Pure; workers too. A 256³
  sphere meshes in about 0.17 s.

- **`SlicePlanesWidget` in `napari-js/overlays`** (napari's 3D plane widget): three orthogonal slice
  planes through a volume, translucent quads in the axes' colours (`DEFAULT_AXES_COLORS`, now
  exported), each with a DOM grip over the canvas that drags it along its axis (the cursor's ray
  from `viewer.canvasRay`, nearest the axis line). Positions are data (voxel) coordinates, as
  `VolumeLayer.plane` and clipping planes use them, clamped to the voxel centres, with optional
  `snap`. A move replaces the quad in place (`SurfaceLayer.setData`); grips are projected with the
  viewer's own viewport, so they stay on their planes. `changed` fires on drags (`dragging: true`),
  release and `setPosition`; arrow keys step a focused grip; `linkPlane` keeps the volume's `plane`
  on one of them. Pure helpers: `volumeDataToWorld`, `slicePlaneCorners`, `slicePlaneGripPoint`,
  `rayAxisParam`. Playground demo 9.

- **Real-GPU tests (`npm run test:gpu`).** The real `Viewer` in headless Chromium (Vitest browser
  mode, Playwright), pixels read back with `readDisplayedPixels` and checked against the CPU
  references (`mapScalar`, `buildLabelLut`, `volumePlaneSlice`, …) and geometry rather than golden
  images; every WGSL shader is compiled and checked for errors. They skip without a WebGPU adapter
  unless `NAPARI_GPU_REQUIRED=1`. CI runs them on Chromium's SwiftShader adapter in a `gpu` job.

### Changed

- **Translucent surfaces write no depth and draw last.** A `SurfaceLayer` that lets what is behind it
  show through (`translucent`: not opaque blending, and an opacity, colour alpha or vertex alpha
  below 1) is still hidden by opaque geometry in front of it but no longer hides what is drawn
  behind it; the renderer draws such surfaces after every other 3D layer, farthest first
  (`drawOrder3D`). Before, a surface added after a translucent one was hidden behind it.

### Fixed

- **Iso-surface lighting**: the volume shader lit the iso-surface by the density gradient, which
  points into the surface, so the faces toward the light got only the ambient term. It uses the
  outward normal now. Found by the GPU tests.

## [0.15.0]

The APIs the sci-image-visualizer code review asked napari-js to own: layer reordering without GPU
re-uploads, packed per-point colours and per-point symbols, per-shape colours, RGBA colormaps and
`transparentBelow`, `invert` on the 3D layers, napari-style picking, whole-level tile reads, and four
subpath entries — `napari-js/testing` (a GPU-free `HeadlessViewer`), `napari-js/overlays`,
`napari-js/colormaps` and `napari-js/geometry`. Each replaces a workaround a consumer had to carry.

### Added

- **`LayerList.move(layer, index)` and `LayerList.insert(index, layer)`** (napari's
  `LayerList.move`/`insert`). Restacking by remove + re-add disposes the layer's GPU visual and
  re-uploads its whole buffer on the next frame; `move` only reorders `items`, emitting `moved`
  and `changed` but never `removed`/`added`, so the renderer keeps the visual it already has.

- **Packed per-point colours.** `PointsLayer` `faceColor`/`borderColor` accept a `Float32Array` of
  RGBA (length 4N), copied straight into the instance buffer instead of via N tuples.
  `Points3DLayer` gains `colors` (option + setter, same packing): when set it wins over
  `values` + `colormap`, its alpha multiplies `alphas`, and it moves only the style clock.
  `Points3DLayer.colorAt(i)` is the CPU reference for that combination. Wrong lengths throw.

- **`invert` on `VolumeLayer`, `SurfaceLayer` and `Points3DLayer`** (option + live setter), and on
  `VolumeChannel`/`VolumeChannelUpdate`, with `ImageLayer`'s order: window → invert → gamma →
  colormap. Replaces reversing the colormap, which differs once gamma ≠ 1. On a volume only the
  colour inverts; the MIP maximum, translucent alpha and iso threshold use the un-inverted value.

- **`Camera3D.worldPerPixel(viewportHeight)`**: world units per CSS pixel at the target's depth,
  `2 · distance · tan(fov / 2) / viewportHeight` — the 3D analog of `1 / zoom`, for a scale bar.
  `pan` now uses it instead of inlining the formula; its behaviour is unchanged.

- **`napari-js/testing`**, a GPU-free test double: the whole public API with `Viewer` bound to
  `HeadlessViewer` — the real model, layers, `add*`, framing and canvas maths, no device, readback
  a blank frame. Replaces hand-written stubs that drift from the library. `Viewer`'s GPU-free half
  moved into a shared `ViewerBase`, so the two cannot diverge; the main bundle is still one file.

- **Per-point marker symbols.** `PointSymbol` grows to napari's set (`diamond`, `star`, `cross`,
  `x`, `triangle_up`/`_down`, `arrow`, `tailed_arrow`, `hbar`, `vbar`, `clobber`) plus `hexagon` and
  `pentagon`; napari aliases (`'o'`, `'+'`, `'^'`, …) resolve. `PointsLayer.symbols` takes one code
  per point (`Uint8Array`, `pointSymbolCode(name)`; 255 = the layer `symbol`), drawn as SDFs with
  the existing border. `pointSymbolDistance` is the CPU reference. `borderWidth` is now a uniform.

- **Per-shape colours on `ShapesLayer`**: `faceColor` (option + setter), napari Shapes'
  `face_color` — one RGBA or a packed `Float32Array(4 · shapeCount)`. When set it wins over
  `values` + `colormap`; null restores them. Uploaded per shape (a storage buffer), so a recolour
  re-expands nothing. `colorAt(i)` / `colorMode()` are the CPU reference.

- **Alpha in colormaps, and `ImageLayer.transparentBelow`.** `ColorStop.color` may be RGBA
  (alpha interpolated, `Colormap.sampleRGBA`, carried in the LUT); a scalar image multiplies it
  into its alpha. `transparentBelow` (option + setter, a uniform) draws values ≤ the low contrast
  limit fully transparent, so a density map recolours on a `contrastLimits` change without a
  re-upload. `mapScalarRGBA` is the CPU reference. Other colormapped layers still use RGB only.

- **Picking.** `GridIndex`, a bucket grid over any 2D coordinate set (`ScreenIndex` now builds on
  it). `PointsLayer.pick(worldX, worldY, { tolerance, radiusAt, pickable, tieBreak })` — napari's
  `get_value`: `'topmost'` (default, last drawn) or `'nearest'`, over a lazily built index rebuilt
  on `dataVersion`. `PointPicker(viewer, points3d, { maxReach })` owns the 3D policy: lazy
  re-projection on camera / data / resize into reused buffers, the screen index, layer-style
  radii and muting. `Viewer.viewportSize()` gives the canvas size in CSS px.

- **`Viewer.canvasTransform()` and `worldToCanvasLocal(x, y)`** (on `ViewerBase`, so also
  `HeadlessViewer`): the 2D camera's world → canvas-local CSS-px affine `[a, b, c, d, e, f]` and
  its point form, with no `getBoundingClientRect()` read. An SVG overlay sets one
  `matrix(...)` per camera change instead of a layout read per vertex.

- **`visibleTiles(..., scales, { order, limit })`**: `order: 'center-out'` lists the tiles nearest
  the view's centre first (ties row-major) so a streaming consumer fills the middle of the screen
  first; `limit` keeps the first N after ordering. Without options the list is unchanged.

- **Whole-level reads from a `TiledSource`**: `readLevel(source, z, opts)` picks the finest level
  within `maxTiles`/`maxTextureDim` (`chooseStitchLevel`, on `selectLevel`/`tileGrid`), stitches it
  with bounded concurrency and box-downscales to `maxSide`; `assembleVolume` stacks z-slices into a
  uint8 volume with progress; `bitmapToScalar`/`rgbaToScalar` decode images. All cancel via
  `AbortSignal`, which is also passed to `fetchTile(key, signal?)`.

- **`napari-js/overlays`**: `ScaleBarOverlay` (2D zoom or the 3D camera's `worldPerPixel`),
  `AxesLabelsOverlay` (projected 3D axis text) and `NavigatorOverlay` (minimap on
  `visibleWorldRect`), each `(host, viewer, opts)` with `dispose()`. The pure `scaleBarFor` snaps
  to the nearest 1/2/5 × 10ⁿ and `formatLength` picks the unit. A second entry, like `testing`.

- **`napari-js/colormaps`**: all 83 matplotlib colormaps as exact 256-entry tables, one
  tree-shakeable `Uint8Array(768)` export each (base64 in source), plus `COLORMAP_LUTS`,
  `matplotlibColormap(name)` and `lutColormap(name, lut)` (also in the main entry). Licences are
  noted in `src/colormaps/luts.ts`.

- **`INFERNO`** colormap (`'inferno'` by name).

- **`napari-js/geometry`**: `rasterizePolygon` (scanline, pixel-centre rule, holes),
  `pointInRing`/`pointInPolygonWithHoles`/`ringArea`, `labelComponents` (4/8-connected, by value),
  `traceContours` (outer rings + holes along pixel edges, unclamped `origin`; exact round trip with
  `rasterizePolygon`) and `floodFill`. Ported and generalised from SIV's wand service.

- **`autoContrastLimits(histogram, saturation)`**: saturation-based auto contrast that clips a
  fraction at each end and ignores a dominant padding bin. In the main entry and `geometry`.

- **`parseColor(css): RGBA | null`** (napari's `transform_color` for one colour): `#rgb`, `#rgba`,
  `#rrggbb`, `#rrggbbaa`, `rgb()`/`rgba()` (comma, space or slash syntax, percentages) and the basic
  named colours, including matplotlib's `r g b c m y k w`. Null when unparseable, so each caller
  picks its fallback.

- **`LruCache<V, K = string>`**: the key type is generic (numbers, objects by identity…), so
  numeric-keyed caches can use it too. `V` stays first, so `LruCache<V>` is unchanged.

### Changed

- **`addVolume` frames like the other 3D adders**: on `layer.bounds()` through `framingFor` (field
  of view and canvas aspect), not `Camera3D.frame`'s `max(w, h, d) × 1.8`. Same target (the
  origin); the distance now fits the box's half-diagonal, so the camera sits further back
  (about 26% for a cube on a landscape canvas) and a portrait canvas no longer clips.

- **`VIRIDIS` and `MAGMA` are matplotlib's exact 256-entry tables**, not 6-anchor approximations.
  Costs the main bundle about 3 kB gzip (with `INFERNO`).

- **`tintColormap` parses with `parseColor`**, so it also takes `rgb()` and named colours. Bare hex
  without `#` still works; a partly invalid hex now gives black as a whole rather than per channel,
  and the name is always lower-case `tint-rrggbb`.

## [0.14.0]

Renderer-owned 3D projection, picking, per-point styling and camera framing. Each of these
existed as a workaround in a consumer because the API did not offer it; an ownership audit
against sci-image-visualizer found five such, and this release takes them back.

### Added

- **3D world-to-screen projection.** `projectPoint` / `projectPoints`, and
  `Viewer.projectPoints()` which supplies the live view-projection and the canvas size in CSS
  pixels. A host that wants to put anything over a 3D scene — a DOM label, a tooltip, a lasso,
  a hit test — previously had to multiply `Camera3D.viewProjection()` by hand, index it
  column-major, do the perspective divide and remember that NDC y points up while the screen's
  points down. Every host writes the same fifteen lines, and each copy is free to disagree with
  the renderer about what is on screen; one consumer had already written it twice, in two files,
  with two different behind-the-eye conventions.

  A point the rasteriser would not draw comes back `visible: false` with `NaN` coordinates. Both
  the near and far planes count, not just the eye: `Camera3D` derives `near` and `far` FROM the
  camera distance, so the planes sweep through a stationary cloud as the camera moves, and a
  `w > 0` test alone reports points the renderer has clipped. `NaN` rather than a sentinel like
  `(0, 0)` — the canvas corner is a real position, so a caller who skips the check would place an
  overlay there instead of hiding it.

  Batch projection reuses caller-supplied buffers, since a large cloud is re-projected on every
  camera change.

- **Depth-aware 3D picking.** `nearestProjectedIndex` takes the depths `projectPoints` produced
  and returns the FRONT-most candidate, tie-broken by cursor distance. `nearestPointIndex` had no
  3D counterpart, so hosts picked on projected coordinates by nearest centre — and in a dense
  cloud the cursor covers many points, so that returns whichever is best aligned, including ones
  drawn behind something opaque. These billboards are depth-tested, so a picker that ignores depth
  disagrees with the picture.

  `ProjectedPickOptions` adds `radiusAt` and `pickable`, so picking can describe the same picture
  the layer draws: a marker scaled up per point is found, and one muted to transparency — which
  the shader discards — is not. Callbacks rather than arrays, matching `nearestPointIndex`'s
  existing `sizeAt`.

- **`ScreenIndex`**, a screen-space bucket grid over a projection, with `pickLinear`,
  `SCREEN_INDEX_MIN_POINTS` and `ScreenIndexOptions`. At 3.7M points a linear pick is ~12.6 ms per
  pointer move against ~0.066 ms indexed — about 190x — for a ~43.5 ms build.

  Build it LAZILY, on the first pick after the projection changed, not when the camera moves:
  an orbit drag changes the camera every frame, so building eagerly would spend the build cost per
  frame serving picks nobody is making, which is strictly worse than the scan it replaces.

  The grid overhangs the canvas by `maxReach` on every side, because a marker has size — its
  centre can sit off the canvas while part of it is drawn and pickable.

- **Per-point `alphas` and `sizes` on `Points3DLayer`**, multiplying the layer-wide `opacity` and
  `size`. With one opacity for the whole cloud, a host highlighting a subset had to draw it again
  in a second layer, keep that in step through every colormap, window and size change, and accept
  that the two depth-sorted against each other as separate draws. Both default to 1, so a layer
  that sets neither renders exactly as before.

- **`dataVersion` and `styleVersion` on `Points3DLayer`**, so a change is a mutation rather than a
  new layer — and, since adding a 3D layer framed the camera, so a recolour is no longer a camera
  jump the host has to undo.

- **An explicit camera framing policy.** `Fit3D` (`'always' | 'once' | 'never'`) as
  `ViewerOptions.fit3d` or per add, plus `Viewer.fitToLayers()`, `Viewer.resetFit3D()`, and the
  pure `Fit3DState`, `unionBounds`, `resolveFit`, `framingFor` (`FramingView`) and `Bounded`.
  Every 3D add used to reframe unconditionally, so a scene built from more than one layer jumped,
  and the only defence was to save the camera's five fields around each add and put them back.

  `fitToLayers()` frames on the UNION of every bounded layer: a point cloud inside a reference
  volume is one scene, and framing on whichever layer was added last shows a part of it.

- **`VolumeLayer.bounds()`**, so a volume takes part in that union.

### Changed

- **`Points3DLayer.values` is a validating accessor**, not a bare field. Assigning to it checks the
  length, bumps `dataVersion`, emits, and retunes a contrast window that was DERIVED from the data
  — replacing `[10, 30]` with `[100, 300]` used to keep the old window, so every point clamped to
  the top of the LUT. A window the caller pinned is left alone, matching `ShapesLayer`.

- **The 3D instance data is two vertex buffers**, not one interleaved six floats:
  `POINTS3D_INSTANCE_FLOATS` is replaced by `POINTS3D_DATA_FLOATS` (`[x, y, z, value]`) and
  `POINTS3D_STYLE_FLOATS` (`[alpha, sizeScale]`), with `buildInstanceData()` and `buildStyleData()`
  on two version counters. They change on different clocks — a selection click touches only the
  style — and interleaving meant re-uploading the geometry with it: 88.8 MB and 32.9 ms at 3.7M
  points to change 29.6 MB, now 29.6 MB and 21.5 ms.

- **Framing distance derives from both half-angles of the frustum**, not a fixed `radius * 2.5`.
  A constant factor assumes one field of view and one viewport shape, and the horizontal
  half-angle shrinks with the aspect ratio: the corners of a 1000x100x100 scene projected to
  |NDC| 2.0 at 400x800 and 5.1 at 200x1000. It was already slightly tight in landscape — 2.5
  against the 2.61 the vertical angle alone needs at the 45 degree default — so this widens the
  common case as well as fixing portrait.

- `fit3d` defaults to `'always'`, so existing callers see no behavioural change from the policy
  itself.

### Fixed

- `unionBounds` no longer accepts a layer whose `bounds()` is 2D or nullable. `ShapesLayer` has
  one too, and a guard that only checked for the METHOD took it: an empty one threw, and a
  non-empty one contributed an `undefined` z. Order decided which — trailing a 3D layer the
  `undefined` lost every comparison and the bug hid; leading, it seeded the union and the camera
  target came out NaN.

- `ScreenIndex` and the linear picker agree at the canvas edges and at the exact endpoints of
  `maxReach`, on both sides. Two defects, both found in review: the first grid dropped every centre
  outside the viewport, and the second kept the two ends of its margin asymmetric — `ceil` sizing
  put the exact upper endpoint one cell past the grid whenever the span divided evenly, so
  `width + maxReach` was excluded while `-maxReach` was kept.

- `ScreenIndexOptions` is exported from the package root; it was part of the public constructor
  contract with no supported import path.

## [0.13.0]

### Added

- **`zoomSmoothingMs`** on `ViewerOptions` and `CameraControlOptions`. The 2D wheel now sets a
  TARGET zoom and eases toward it over frames instead of jumping there on the event itself, which
  is the whole of what made the wheel feel steppy next to OpenSeadragon on the same images — OSD
  animates every notch through a spring. Set `0` for the previous instant behaviour.

  Eased in LOG space, because zoom is multiplicative: 1x to 4x is the same perceptual distance as
  4x to 16x, so easing the raw factor makes zoom-in crawl and zoom-out snap. OSD reaches the same
  conclusion from the other direction — its zoom spring is the only one it constructs with
  `exponential: true`. The default time constant of 90ms settles in about 415ms (an exponential
  covers 99% in ln(100) time constants).

  The cursor anchor is re-read on every event and held on every FRAME rather than only at the end,
  so the point under the cursor stays under it for the whole animation and a burst of events while
  the cursor moves follows the cursor. Events compound onto the target in flight instead of
  restarting from wherever the animation has reached, so a fast scroll travels as far as a slow one
  — which matters most on a trackpad, where one swipe is a burst.

- **`wheelZoomSpeed` on the 3D orbit controls** (`OrbitControlOptions`). `ViewerOptions` documented
  this but it never reached 3D: the viewer called `attachOrbitControls` with no options at all.

- **`DEFAULT_WHEEL_ZOOM_SPEED`, `WHEEL_DELTA_CLAMP` and `DEFAULT_ZOOM_SMOOTHING_MS`** are exported,
  so a host that wants to match the wheel to another renderer can derive its setting from the real
  values rather than copying the numbers.

### Changed

- **Gentler wheel zoom.** One notch moved 3.67%, which compounds quickly on a trackpad; it is now
  about 2.9%, roughly 24 notches to double rather than 19.

- Wheel-delta normalization moved into `camera/wheel.ts`, shared by the 2D and 3D paths. It is not
  specific to either: browsers report deltas in three units and the same physical gesture differs
  by more than an order of magnitude between them — Chrome sends one ~100px event per notch,
  Firefox reports line mode with a `deltaY` around 3, and a trackpad's momentum ticks reach several
  hundred px.

### Fixed

- **The 3D wheel dolly was never normalized**, having been written against the raw `deltaY`. One
  Chrome mouse notch dollied **16.18%** — about 4.4x the 2D wheel — a single trackpad momentum tick
  dollied **1.82x**, and Firefox's line mode moved **0.45%**, so one gesture differed by 36x between
  two browsers. It now shares the 2D path's normalization and clamp.

- **The animated zoom yields the camera** when anything else moves it mid-flight. The first cut
  watched the zoom only, so a host pan — or a `fit()` landing on the current zoom — was not
  recognised, and the animation kept re-centring each frame to hold its stale anchor: setting
  `camera.center = [123, -456]` mid-animation left the centre at 129.91.

## [0.12.0]

### Added

- **`ShapesLayer` — closed polygon rings in 2D** (`viewer.addShapes(coords, offsets, opts)`), the
  napari `Shapes` analog restricted to rings. Geometry arrives **flat**: `coords` is
  `[x0,y0,x1,y1,…]` and `offsets` holds `shapeCount + 1` vertex offsets, so shape `i` is
  `coords[2*offsets[i] .. 2*offsets[i+1])` and closes implicitly. That is the shape segmentation
  comes in, and the only shape that survives 10⁵–10⁶ cells — one object and one array per polygon
  would dominate memory long before the GPU noticed.

  Draws boundaries (`draw: 'outline'`, a `line-list`) or interiors (`'fill'`, a centroid fan), and
  colours by **one scalar per shape** through a colormap, so a cluster id or a measurement maps to
  colour without the caller expanding anything per vertex. `values` and `positions` live in
  separate vertex buffers: recolouring rewrites the smaller one and leaves 10⁶ positions untouched.

  The expansion is **pure, GPU-free** — `ringsToOutline`, `ringsToFan` and `polygonKernelPoint`,
  plus `shapeVertexCount` to size a buffer before paying for it — following `heightField`'s
  precedent and unit-tested the same way. The fan is exact for every **star-convex** ring, which
  cell and nucleus boundaries are: its apex comes from the ring's KERNEL (the intersection of its
  edges' interior half-planes) rather than from the vertex mean, which is only guaranteed to lie
  inside a CONVEX ring. A ring with an empty kernel is not star-convex at all and needs a general
  triangulation, which this is not; it falls back to the mean and may self-overlap. WebGPU has no
  line width, so an outline is one device pixel at any zoom.

  Measured before it was written: 2.4 M edges draw in ~3.5 ms and 24 M in ~7 ms, and filled cells
  are cheaper than outlines. Playground demo **8** exercises both modes over an image.

### Changed

- **`acquireDevice` now requests the adapter's buffer limits.** `requestDevice` otherwise grants the
  spec defaults — 256 MiB per buffer, 128 MiB per storage binding — whatever the hardware offers,
  and a layer that needs more fails **asynchronously**: the allocation is dropped, the buffer reads
  as zeros, and nothing throws, so it presents as a coordinate bug rather than a limits one. The
  request asks for the adapter's own values (which can never exceed them) and falls back to the
  defaults if an implementation refuses, since device acquisition must not regress.
- **`ShapesVisual` refuses an over-limit expansion loudly**, naming the size, the shape count and
  `maxBufferSize`, instead of allocating past the limit and drawing nothing.

## [0.11.1]

### Changed

- **The project now lives at
  [TheJacksonLaboratory/napari-js](https://github.com/TheJacksonLaboratory/napari-js).** Repository,
  homepage, bug-tracker, and security-advisory links point at the new org. The package name on npm
  (`napari-js`) is unchanged, as are the MIT terms — The Jackson Laboratory is added alongside the
  original creator in `LICENSE`.
- **`package-lock.json` version field corrected.** It had drifted at `0.1.1` since that release while
  `package.json` moved on; both now track the real version.

### Added

- **README: integration guide for the primary consumer**, `sci-image-visualizer` — dependency and
  adapter wiring, plot-type dispatch, and rendered screenshots (volume, multi-channel, iso-surface,
  axes gizmo) under `docs/images/`.
- **README acknowledgments** crediting upstream [napari](https://napari.org) (BSD-3-Clause), whose
  layer model, naming, and rendering semantics napari-js follows.

## [0.11.0]

### Changed

- **`VolumeLayer.voxelSize` is now live-mutable.** Setting it bumps a `geometryVersion` and rebuilds
  only the model matrix (the volume texture is untouched), so a host can restretch an axis smoothly
  — e.g. an interactive Z-height gizmo — without re-uploading the volume.
- **`AxesLayer` dimensions (`width`/`height`/`depth`) are now live-mutable** (settable, bumping
  `geometryVersion`), so the gizmo box can follow a volume restretch in real time.

## [0.10.0]

### Added

- **Per-axis voxel scale on volumes (`VolumeLayer.voxelSize`).** New `voxelSize?: [sx, sy, sz]`
  option (napari's `scale`, default `[1, 1, 1]`). The rendered box is `[width*sx, height*sy,
depth*sz]` and the camera frames that world box, so an anisotropic stack — e.g. XY downsampled
  but Z kept — holds its true proportions instead of the raw voxel-count aspect. Threaded through
  `VolumeChannel.voxelSize` in `MultiChannelVolumeView`. The raymarch samples in normalized texture
  space, so the box scale is independent of the sampling resolution: changing the decimate factor
  changes detail, not the volume's shape.

## [0.9.3]

### Added

- **3D scatter (`Points3DLayer`)** — `Viewer.addPoints3D(positions, values?, opts?)` renders a 3D
  point cloud: `positions` (N×3, world coords) with optional per-point `values` colored through a
  colormap (windowed by `contrastLimits` + `gamma`). Drawn as instanced, screen-facing billboards
  (disc SDF, `size` in px), depth-tested against the 3D pass so points occlude under the orbit
  camera; frames the camera on the point bounds. Complements the 2D `PointsLayer`. Playground demo 7.

## [0.9.2]

### Added

- **Surface wireframe.** `SurfaceLayer.wireframe` (and the `wireframe` option) renders the mesh as
  its triangle edges (a `line-list`, colored by the value LUT, fullbright) instead of a filled,
  shaded surface — toggle it live with no geometry rebuild. `buildEdgeIndices()` derives the edge
  index buffer from the faces. Playground demo 6 toggles it with `w`.

## [0.9.1]

### Added

- **`heightField` — `center` option + windowed heights.** `heightField(..., { center: true })` centers
  the mesh on the origin (all axes) so it can be wrapped in an origin-centered `AxesLayer` gizmo and
  framed like a volume. Heights are now clamped into `[0, zScale]` for intensities outside `zLimits`,
  so an explicit contrast window maps 1:1 to relief (a consumer can re-run `heightField` with the
  live `[min, max]` to make the surface's Z follow the contrast window).

## [0.9.0]

### Added

- **Surface layer** — a 3D triangular mesh (the napari `Surface` layer analog), the last of
  napari's core layer types to be ported. `Viewer.addSurface(vertices, faces, values?, opts?)`
  takes `vertices` (N×3, world/data coords, x-fastest), `faces` (M×3 triangle indices), and
  optional per-vertex `values` colored through a colormap (windowed by `contrastLimits` + `gamma`;
  defaults to coloring by z). It switches the viewer to 3D and frames the orbit camera on the mesh
  bounds. Rendered as an indexed triangle mesh with **depth testing** and two-sided, screen-space
  flat shading (normals derived per-fragment via `dpdx`/`dpdy` — no per-vertex normals needed).
- **`heightField(data, cols, rows, opts?)`** — a pure, GPU-free helper that turns a 2D scalar grid
  into a height-field surface mesh (z = normalized intensity), the classic "surface plot". Supports
  `zScale`, `zLimits`, and `stride` decimation for large images. Returns generic
  `{ vertices, faces, values }` for `addSurface`, so a host can render a surface in two calls.

### Changed

- **Depth buffer for 3D passes** — the renderer now attaches a `depth24plus` depth texture when
  drawing `ndisplay === 3` layers, so surface meshes self-occlude correctly. Volume and axes
  visuals keep their previous look (they never depth-test or write). 2D passes are unchanged (no
  depth attachment).

## [0.5.1]

### Added

- **Click-to-zoom** — a plain left click zooms in about the cursor; a right click or modifier-click
  (shift/ctrl/alt/meta) zooms out; a left drag still pans (and never triggers click-zoom). Tunable
  via `ViewerOptions.clickZoomFactor` (default 2×; 0 disables). Mirrors OpenSeadragon's click-zoom.

### Changed

- **Gentler, tunable wheel zoom** — lower default sensitivity + a tighter per-event delta clamp so
  high-resolution mice / trackpad momentum zoom smoothly. Override via `ViewerOptions.wheelZoomSpeed`.

## [0.5.0]

### Added

- **Arbitrary (non-power-of-two) tiled pyramids** — `TiledSource.levelScales?: number[]` supplies an
  explicit per-level downsample factor (level-0 units per level pixel, ascending). The pyramid
  helpers (`levelScale`/`levelDims`/`tileGrid`/`visibleTiles`/`selectLevel`) and `TiledImageVisual`
  honour it, so a server pyramid with arbitrary level ratios (e.g. Bio-Formats / `/tiles/info`)
  renders with correct level selection and tile placement, refining to higher resolution on zoom.
  Omit it for the classic power-of-two behaviour (unchanged).

## [0.4.2]

### Changed

- **Gentler wheel zoom** — the 2D wheel-zoom handler now normalizes the wheel delta across devices
  (line/page `deltaMode`) and clamps it per event, so high-resolution mice and trackpad momentum
  zoom smoothly instead of in large, over-sensitive jumps. Sensitivity is a single tunable constant.

## [0.4.1]

### Fixed

- **Readback format mismatch** — `readDisplayedPixels()` (and `screenshot()`/`histogram()`, which
  build on it) rendered into a hardcoded `rgba8unorm` texture while the layer pipelines are built
  for the canvas/swapchain format. On platforms whose preferred canvas format is `bgra8unorm`
  (e.g. Metal) this produced a WebGPU validation error ("attachment state … is not compatible")
  on every readback. The readback texture now uses the target format and `readTextureToRGBA`
  swizzles BGRA→RGBA, so callers still get RGBA bytes.

## [0.4.0]

### Added

- **Runtime control toggle** — `Viewer.setControlsEnabled(enabled)` and the `controlsActive`
  getter attach/detach the pointer pan/zoom (2D) and orbit (3D) controls on demand. A host can
  disable navigation so it owns the pointer for region drawing (rectangle/polygon/lasso), then
  re-enable it to restore navigation. The `controls` constructor option is now toggleable at
  runtime rather than fixed at construction.

## [0.3.0]

### Added

- **3D camera drag modes** — `Camera3D.dragMode` (`'rotate'` | `'pan'` | `'zoom'`) plus
  `Camera3D.pan(dx, dy, viewportHeight)`; the orbit controls branch a pointer drag accordingly
  (the wheel still always dollies). `Viewer.setCameraDragMode(mode)` lets a host switch it
  (e.g. orbit / pan / zoom toolbar buttons). Enables interactive volume navigation beyond
  orbit-only.

## [0.2.1]

### Changed

- Documentation: README adds a Features list and a library Install/Use example, and references
  the originating issue [jit-ui#102](https://github.com/TheJacksonLaboratory/jit-ui/issues/102);
  `docs/06` links the tracking issue and marks Phase C underway. (No code changes.)

## [0.2.0]

### Added

- **Device-loss recovery** — on `GPUDevice.lost` (GPU reset/driver crash), the viewer
  re-acquires a device and rebuilds the canvas target, renderer, and all layer textures.
- **uint16 / uint32 labels** — `LabelsLayer` / `Viewer.addLabels` accept
  `Uint8Array | Uint16Array | Uint32Array`; ids are stored in an `r32uint` texture and
  integer-fetched (`textureLoad`), so label ids > 255 render correctly.
- **`ImageBitmap` tile chunks** — `TiledSource.fetchTile` may return a decoded `ImageBitmap`
  (e.g. a PNG tile from a server), uploaded via `copyExternalImageToTexture`.
- **Per-channel native histogram** — `Viewer.layerHistogram(layer, bins)` computes a
  histogram from a single-channel image layer's in-memory source at native bit depth, plus a
  pure `histogramScalar()` helper.

## [0.1.1]

### Added

- Host-embedding APIs: `Viewer.worldToCanvas()`, `Viewer.visibleWorldRect()`, and optional
  `ResizeObserver` auto-resize (`autoResize` option).
- Multi-demo playground with a dropdown selector (image, multi-channel, tiled + z-stack,
  points + labels, volume) for browser verification.
- Coverage tooling (`npm run test:coverage`) and expanded unit tests.
- `docs/08` — landscape & related work (how napari-js differs from Viv/vizarr and the
  Python-in-browser napari direction).

## [0.1.0]

- Initial release. Phase B milestones NJ-0…NJ-5+: WebGPU image rendering
  (single / multi-channel / 16-bit / float32), tiled + pyramidal large images with z-stacks,
  points (SDF markers), labels, and 3D volume raymarching (MIP / translucent / iso), plus
  pixel readback, screenshot, and histogram. Tag-triggered CI/CD publishes to npm with
  provenance.
