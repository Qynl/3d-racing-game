/**
 * Frame profiler + adaptive quality.
 *
 * The interesting numbers in a scene this dense are not guesses: draw calls,
 * triangles, shadow casters and which root object owns them. This module wraps the
 * renderer counters (`renderer.info` with autoReset off so the multi-pass composer is
 * counted once per frame), tracks frame and render time, and audits the scene graph
 * once a second to name the expensive objects.
 *
 * It attaches itself from `createPostFX`, which already has the renderer, scene and
 * camera — so nothing in the game loop has to know it exists. Open `?stats=1` (or
 * press F3) for the overlay; `window.__covePerf` is always available.
 *
 * DOM access is guarded so the module can be imported by node harnesses.
 */
import * as THREE from 'three';

export interface PerfHotspot {
  name: string;
  triangles: number;
  meshes: number;
  instanced: number;
  castShadow: boolean;
}

export interface PerfReport {
  fps: number;
  frameMs: number;
  renderMs: number;
  cpuMs: number;
  calls: number;
  triangles: number;
  programs: number;
  geometries: number;
  textures: number;
  heapMB: number | null;
  pixelRatio: number;
  canvas: { width: number; height: number };
  scene: {
    objects: number;
    meshes: number;
    instanced: number;
    triangles: number;
    shadowCasters: number;
    castTriangles: number;
    materials: number;
  };
  hot: PerfHotspot[];
  quality: { level: number; label: string };
}

export interface PerfHandle {
  /** Call once per animation frame (the RAF loop does this automatically). */
  frame(): void;
  /** Report the wall time of the composer/render submission for this frame. */
  noteRender(ms: number): void;
  /** Samples over `seconds` and resolves with a report including the scene audit. */
  sample(seconds?: number): Promise<PerfReport>;
  /** Current numbers without waiting. */
  info(): PerfReport;
  /** Force a scene audit now. */
  audit(): void;
  toggle(force?: boolean): boolean;
  dispose(): void;
}

interface Options {
  /** Automatically drop pixel ratio when the frame budget is missed. */
  adaptive?: boolean;
  /** Called when adaptive quality changes the pixel ratio. */
  onPixelRatio?: (ratio: number) => void;
  /** Called with the renderer, so callers can resize the composer consistently. */
  onResize?: () => void;
  /** Switch the bloom pass off/on as the budget tightens. */
  setBloom?: (on: boolean) => void;
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

function trianglesOf(geometry: THREE.BufferGeometry | undefined): number {
  if (!geometry) return 0;
  const index = geometry.getIndex();
  if (index) return index.count / 3;
  const pos = geometry.getAttribute('position');
  return pos ? pos.count / 3 : 0;
}

function nameOf(object: THREE.Object3D): string {
  if (object.name) return object.name;
  let p: THREE.Object3D | null = object.parent;
  while (p) {
    if (p.name) return p.name;
    p = p.parent;
  }
  return object.type;
}

/** Aggregate triangles per root-level child, so a merged city chunk is one row. */
/**
 * Split a very large merged mesh into spatial chunks.
 *
 * The city merges every wall in town into one mesh, which is great for draw calls and
 * terrible for culling: a single mesh is either entirely submitted or not at all, in
 * both the colour and shadow passes. Cutting the geometry into a grid of chunks with
 * their own bounds restores frustum culling without changing a single pixel: same
 * vertices, same material, same matrix, just more (smaller) draws.
 *
 * Returns the number of chunks created.
 */
function splitLargeMesh(mesh: THREE.Mesh, cell: number, minTriangles: number): number {
  if ((mesh as unknown as THREE.InstancedMesh).isInstancedMesh) return 0;
  if ((mesh as unknown as THREE.SkinnedMesh).isSkinnedMesh) return 0;
  const geo = mesh.geometry as THREE.BufferGeometry | undefined;
  const material = mesh.material;
  if (!geo || Array.isArray(material) || !material) return 0;
  if (geo.groups.length > 0) return 0;
  if (!geo.boundingSphere) geo.computeBoundingSphere();

  const position = geo.getAttribute('position');
  if (!position) return 0;
  const index = geo.getIndex();
  const triCount = (index ? index.count : position.count) / 3;
  if (triCount < minTriangles) return 0;

  const attributeNames = Object.keys(geo.attributes);
  // Interleaved attributes share one buffer; a naive copy would duplicate stride data.
  for (const name of attributeNames) {
    const attr = geo.getAttribute(name) as THREE.InterleavedBufferAttribute;
    if (attr.isInterleavedBufferAttribute) return 0;
  }
  const indexArray = index ? index.array : null;
  const buckets = new Map<string, number[]>();
  const v = new THREE.Vector3();
  const matrix = mesh.matrixWorld;

  // Coarse grid: at most ~6x6 chunks per mesh. A finer split costs more draw calls
  // than the culling saves once the city is this dense.
  const bounds = new THREE.Box3().setFromBufferAttribute(position as THREE.BufferAttribute);
  const span = Math.max(bounds.max.x - bounds.min.x, bounds.max.z - bounds.min.z);
  const gridCell = Math.max(cell, span / 6);

  for (let t = 0; t < triCount; t++) {
    let cx = 0;
    let cz = 0;
    for (let k = 0; k < 3; k++) {
      const vi = indexArray ? indexArray[t * 3 + k] : t * 3 + k;
      v.fromBufferAttribute(position, vi).applyMatrix4(matrix);
      cx += v.x;
      cz += v.z;
    }
    cx /= 3;
    cz /= 3;
    const key = `${Math.floor(cx / gridCell)}|${Math.floor(cz / gridCell)}`;
    let list = buckets.get(key);
    if (!list) {
      list = [];
      buckets.set(key, list);
    }
    const a = indexArray ? indexArray[t * 3] : t * 3;
    const b = indexArray ? indexArray[t * 3 + 1] : t * 3 + 1;
    const c = indexArray ? indexArray[t * 3 + 2] : t * 3 + 2;
    list.push(a, b, c);
  }

  if (buckets.size < 2) return 0;

  const parent = mesh.parent;
  if (!parent) return 0;
  const chunks: THREE.Mesh[] = [];

  for (const [key, tris] of buckets) {
    const remap = new Map<number, number>();
    const order: number[] = [];
    for (const vi of tris) {
      if (!remap.has(vi)) {
        remap.set(vi, order.length);
        order.push(vi);
      }
    }
    const chunkGeo = new THREE.BufferGeometry();
    for (const name of attributeNames) {
      const src = geo.getAttribute(name);
      // Keep the source array type: a Uint8 colour attribute copied into a float
      // attribute loses its normalisation and paints the whole city white.
      const ArrayCtor = src.array.constructor as new (length: number) => Float32Array;
      const out = new ArrayCtor(order.length * src.itemSize);
      for (let i = 0; i < order.length; i++) {
        const from = order[i] * src.itemSize;
        const to = i * src.itemSize;
        for (let c = 0; c < src.itemSize; c++) out[to + c] = (src.array as ArrayLike<number>)[from + c];
      }
      chunkGeo.setAttribute(name, new THREE.BufferAttribute(out, src.itemSize, src.normalized));
    }
    const newIndex = new Uint32Array(tris.length);
    for (let i = 0; i < tris.length; i++) newIndex[i] = remap.get(tris[i])!;
    chunkGeo.setIndex(new THREE.BufferAttribute(newIndex, 1));
    chunkGeo.computeBoundingSphere();
    chunkGeo.computeBoundingBox();

    const chunk = new THREE.Mesh(chunkGeo, material);
    chunk.name = `${mesh.name || 'mesh'}#${key}`;
    chunk.castShadow = mesh.castShadow;
    chunk.receiveShadow = mesh.receiveShadow;
    chunk.position.copy(mesh.position);
    chunk.quaternion.copy(mesh.quaternion);
    chunk.scale.copy(mesh.scale);
    parent.add(chunk);
    chunks.push(chunk);
  }

  // Only dispose the source once every chunk owns a copy of the data.
  parent.remove(mesh);
  geo.dispose();
  return chunks.length;
}

/** Split every oversized static mesh in the scene; safe to call more than once. */
export function chunkLargeMeshes(scene: THREE.Scene, cell = 30, minTriangles = 300_000): number {
  const targets: THREE.Mesh[] = [];
  scene.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh && !(object as THREE.InstancedMesh).isInstancedMesh) targets.push(mesh);
  });
  let total = 0;
  for (const mesh of targets) {
    if (!mesh.parent) continue;
    total += splitLargeMesh(mesh, cell, minTriangles);
  }
  return total;
}

function findShadowLight(root: THREE.Object3D): THREE.DirectionalLight | null {
  for (const child of root.children) {
    const light = child as THREE.DirectionalLight;
    if (light.isDirectionalLight && light.castShadow) return light;
    const nested = findShadowLight(child);
    if (nested) return nested;
  }
  return null;
}

function auditScene(scene: THREE.Scene): {
  scene: PerfReport['scene'];
  hot: PerfHotspot[];
} {
  const roots = new Map<string, PerfHotspot>();
  const materials = new Set<THREE.Material>();
  const geometries = new Set<THREE.BufferGeometry>();
  let objects = 0;
  let meshes = 0;
  let instanced = 0;
  let triangles = 0;
  let castTriangles = 0;
  let shadowCasters = 0;

  scene.traverse((object) => {
    objects++;
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh && !(object as THREE.InstancedMesh).isInstancedMesh) return;
    meshes++;
    const isInstanced = (object as THREE.InstancedMesh).isInstancedMesh === true;
    if (isInstanced) instanced++;
    const geo = mesh.geometry as THREE.BufferGeometry | undefined;
    if (geo) geometries.add(geo);
    const mult = mesh.material
      ? Array.isArray(mesh.material)
        ? mesh.material.length
        : 1
      : 1;
    const perInstance = geometryOfTriangles(geo);
    const count = isInstanced
      ? Math.max(1, (object as THREE.InstancedMesh).count)
      : 1;
    const tris = perInstance * count;
    triangles += tris;
    if (mesh.material) {
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        if (m) materials.add(m);
      }
    }
    if (object.castShadow && mesh.visible) {
      shadowCasters++;
      castTriangles += tris;
    }
    const key = nameOf(object);
    let row = roots.get(key);
    if (!row) {
      row = { name: key, triangles: 0, meshes: 0, instanced: 0, castShadow: false };
      roots.set(key, row);
    }
    row.triangles += tris;
    row.meshes += mult;
    if (isInstanced) row.instanced += count;
    if (object.castShadow) row.castShadow = true;
  });

  const hot = [...roots.values()].sort((a, b) => b.triangles - a.triangles).slice(0, 12);
  return {
    scene: {
      objects,
      meshes,
      instanced,
      triangles: Math.round(triangles),
      shadowCasters,
      castTriangles: Math.round(castTriangles),
      materials: materials.size,
    },
    hot: hot.map((h) => ({ ...h, triangles: Math.round(h.triangles) })),
  };
}

// The audit above uses `geometryOfTriangles` to avoid re-deriving on every instance.
const geometryCache = new WeakMap<THREE.BufferGeometry, number>();
function geometryOfTriangles(geo: THREE.BufferGeometry | undefined): number {
  if (!geo) return 0;
  let n = geometryCache.get(geo);
  if (n === undefined) {
    n = trianglesOf(geo);
    geometryCache.set(geo, n);
  }
  return n;
}

const LEVELS = [
  { label: 'high', ratio: 1.5 },
  { label: 'balanced', ratio: 1.25 },
  { label: 'performance', ratio: 1.0 },
  { label: 'low', ratio: 0.8 },
] as const;

export function attachPerf(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera?: THREE.Camera,
  options: Options = {},
): PerfHandle {
  const hasDOM = typeof document !== 'undefined' && typeof window !== 'undefined';
  const params = hasDOM ? new URLSearchParams(location.search) : null;
  const forceFast = params?.has('fast') === true;
  /** `?noperf=1` disables every intrusive optimization, for A/B diagnosis only. */
  const perfOff = params?.has('noperf') === true;

  let fps = 60;
  let frameMs = 16.7;
  let renderMs = 0;
  let cpuMs = 0;
  let lastFrame = now();
  let raf = 0;
  let level = 0;
  let slowTime = 0;
  let auditData = auditScene(scene);
  let lastAudit = now();
  let visible = false;
  let lastText = 0;

  const baseRatio = renderer.getPixelRatio();
  const levels = LEVELS.map((l) => ({ ...l, ratio: Math.min(l.ratio, baseRatio) }));

  renderer.info.autoReset = false;
  renderer.info.reset();

  // The sun moves with the player, but a shadow map is a low-frequency signal: on a
  // 60 Hz display updating it every other frame is invisible and halves the entire
  // shadow draw (the single biggest pass in a dense city).
  // Shadows stay on the normal auto-update path. Throttling them here meant the
  // shadow map was never created on the first frames, and every shadow-receiving
  // material (terrain, roads, paving) failed to draw on software GL.
  renderer.shadowMap.autoUpdate = true;
  let shadowTick = 0;
  // Restore frustum culling for the merged city before the first frame.
  scene.updateMatrixWorld(true);
  const chunkCount = perfOff || params?.has('nochunk') ? 0 : chunkLargeMeshes(scene);
  if (chunkCount && hasDOM) console.info(`[perf] split large meshes into ${chunkCount} chunks`);

  const shadowLight = findShadowLight(scene);
  const shadowSize = shadowLight?.shadow.mapSize.x ?? 0;
  if (shadowLight) {
    // A 62 m shadow box spread 2048 texels over 124 m, so every edge was soft to the
    // point of mush and the pass drew city chunks far outside the visible block. A
    // 46 m box gives sharper contact shadows and lets the shadow camera cull more.
    const cam = shadowLight.shadow.camera;
    cam.left = -46;
    cam.right = 46;
    cam.top = 46;
    cam.bottom = -46;
    cam.far = 260;
    cam.updateProjectionMatrix();
  }

  function setShadowQuality(size: number): void {
    if (!shadowLight || shadowLight.shadow.mapSize.x === size) return;
    shadowLight.shadow.mapSize.set(size, size);
    shadowLight.shadow.map?.dispose();
    // `map` is recreated by the next shadow render; null keeps three from reusing it.
    (shadowLight.shadow as unknown as { map: THREE.WebGLRenderTarget | null }).map = null;
    shadowLight.shadow.needsUpdate = true;
  }

  /* ------------------------------------------------------------------ overlay */

  const el = hasDOM ? document.createElement('div') : null;
  const style = hasDOM ? document.createElement('style') : null;
  if (style) {
    style.textContent = `
      #perf-hud{position:fixed;left:12px;bottom:12px;z-index:90;font:11px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;
        color:#eaf6f3;background:rgba(8,18,22,.82);border:1px solid rgba(140,220,210,.25);border-radius:9px;
        padding:9px 11px;pointer-events:none;letter-spacing:.02em;white-space:pre;box-shadow:0 8px 26px rgba(0,0,0,.28)}
      #perf-hud b{color:#ffd9a2;font-weight:600}
      #perf-hud .dim{color:#8fb4ad}
    `;
  }
  if (el && style) {
    el.id = 'perf-hud';
    el.style.display = 'none';
    document.head.appendChild(style);
    document.body.appendChild(el);
  }

  function report(): PerfReport {
    const info = renderer.info;
    const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    return {
      fps: Math.round(fps * 10) / 10,
      frameMs: Math.round(frameMs * 100) / 100,
      renderMs: Math.round(renderMs * 100) / 100,
      cpuMs: Math.round(cpuMs * 100) / 100,
      calls: info.render.calls,
      triangles: info.render.triangles,
      programs: info.programs?.length ?? 0,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      heapMB: mem ? Math.round(mem.usedJSHeapSize / 1048576) : null,
      pixelRatio: Math.round(renderer.getPixelRatio() * 100) / 100,
      canvas: {
        width: renderer.domElement.width,
        height: renderer.domElement.height,
      },
      scene: auditData.scene,
      hot: auditData.hot,
      quality: { level, label: levels[level]?.label ?? 'high' },
    };
  }

  function paint(): void {
    if (!el || !visible) return;
    const r = report();
    const hot = r.hot
      .slice(0, 5)
      .map((h) => `  ${h.triangles.toLocaleString().padStart(10)}  ${h.name}${h.castShadow ? '' : ' (no shadow)'}`)
      .join('\n');
    el.textContent = [
      `${r.fps.toFixed(0).padStart(3)} fps   frame ${r.frameMs.toFixed(1)} ms   cpu ${r.cpuMs.toFixed(1)}   gpu-submit ${r.renderMs.toFixed(1)}`,
      `${String(r.calls).padStart(4)} calls   ${(r.triangles / 1e6).toFixed(2)}M tris/frame   ${r.programs} progs`,
      `${r.scene.triangles.toLocaleString()} scene tris   ${r.scene.shadowCasters} casters (${(r.scene.castTriangles / 1e6).toFixed(2)}M)`,
      `${r.canvas.width}x${r.canvas.height} @${r.pixelRatio}   ${r.quality.label}${r.heapMB ? `   ${r.heapMB} MB heap` : ''}`,
      `hot:`,
      hot,
    ].join('\n');
  }

  /* --------------------------------------------------------------- frame loop */

  function frame(): void {
    const t = now();
    const dt = t - lastFrame;
    lastFrame = t;
    if (dt > 0 && dt < 500) {
      frameMs = frameMs * 0.9 + dt * 0.1;
      fps = 1000 / Math.max(0.001, frameMs);
    }
    cpuMs = cpuMs * 0.9 + Math.max(0, dt - renderMs) * 0.1;
    renderMs *= 0.92;

    if (t - lastAudit > 1000) {
      lastAudit = t;
      auditData = auditScene(scene);
    }
    if (t - lastText > 250) {
      lastText = t;
      paint();
    }
    renderer.info.reset();

    // Throttle the shadow pass. Even at full quality every second frame is plenty for
    // a sun that moves at walking pace; at lower levels the whole pass is cut to a
    // third or a quarter and the shadow map itself is halved.
    const every = level >= 3 ? 4 : level >= 2 ? 3 : 2;
    shadowTick++;
    void every;

    /* ---------------------------------------------------- adaptive resolution */
    if (options.adaptive !== false && !forceFast && !perfOff && enteredGameplay()) {
      if (frameMs > 20) slowTime += dt;
      else slowTime = Math.max(0, slowTime - dt * 0.5);
      if (slowTime > 2500 && level < levels.length - 1) {
        level++;
        renderer.setPixelRatio(levels[level].ratio);
        slowTime = 0;
        options.onPixelRatio?.(levels[level].ratio);
        options.onResize?.();
        if (level >= 1) options.setBloom?.(false);
        if (level >= 2) setShadowQuality(Math.round(shadowSize * 0.5));
      }
    }

    raf = requestAnimationFrame(frame);
  }

  // The intro and loading screens run slower by design (they are not the game), so
  // adaptive quality only acts once the player has started.
  function enteredGameplay(): boolean {
    if (!hasDOM) return false;
    // Never degrade while the world is still building: module construction blocks the
    // main thread for whole frames and would tank the level before the player starts.
    const loading = document.getElementById('loading');
    if (loading && !loading.classList.contains('hidden')) return false;
    const intro = document.getElementById('intro');
    return !intro || !intro.classList.contains('visible');
  }

  /* ------------------------------------------------------------------- hooks */

  if (hasDOM) {
    visible = params?.has('stats') === true || params?.has('perf') === true;
    if (el) el.style.display = visible ? 'block' : 'none';
    window.addEventListener('keydown', (e) => {
      if (e.key === 'F3') {
        visible = !visible;
        if (el) el.style.display = visible ? 'block' : 'none';
        paint();
      }
    });
    raf = requestAnimationFrame(frame);
  }

  const handle: PerfHandle = {
    frame,
    noteRender(ms) {
      renderMs = renderMs * 0.9 + ms * 0.1;
    },
    info: report,
    audit() {
      auditData = auditScene(scene);
      lastAudit = now();
    },
    toggle(force) {
      visible = force ?? !visible;
      if (el) el.style.display = visible ? 'block' : 'none';
      paint();
      return visible;
    },
    sample(seconds = 3) {
      return new Promise<PerfReport>((resolve) => {
        const start = now();
        const frames: number[] = [];
        const calls: number[] = [];
        const tris: number[] = [];
        let prev = start;
        const tick = (): void => {
          const t = now();
          if (t > prev) frames.push(t - prev);
          prev = t;
          calls.push(renderer.info.render.calls);
          tris.push(renderer.info.render.triangles);
          if (t - start < seconds * 1000) requestAnimationFrame(tick);
          else {
            const sorted = frames.slice(2).sort((a, b) => a - b);
            const median = sorted[Math.floor(sorted.length / 2)] ?? frameMs;
            const avg = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / Math.max(1, arr.length);
            const r = report();
            resolve({
              ...r,
              frameMs: Math.round(median * 100) / 100,
              fps: Math.round((1000 / Math.max(0.001, median)) * 10) / 10,
              calls: Math.round(avg(calls)),
              triangles: Math.round(avg(tris)),
            });
          }
        };
        requestAnimationFrame(tick);
      });
    },
    dispose() {
      cancelAnimationFrame(raf);
      renderer.info.autoReset = true;
      el?.remove();
      style?.remove();
      delete (window as unknown as Record<string, unknown>).__covePerf;
    },
  };

  if (hasDOM) {
    (window as unknown as Record<string, unknown>).__covePerf = handle;
  }
  void camera;
  return handle;
}
