/**
 * Kōlea Bay — sky furniture.
 *
 * Soft Pacific cumulus, painted procedurally into canvas textures and hung on sprite
 * billboards. Three drift layers move at trade-wind pace around the island, and a low
 * warm haze band softens the join between the sea and the sky.
 */
import * as THREE from 'three';
import { Noise, clamp, lerp, mulberry32, smoothstep } from '../engine/noise';
import type { WorldContext, WorldModule } from './types';

type CloudVariant = 'big' | 'soft' | 'wisp';

interface LayerSpec {
  name: string;
  count: number;
  radiusMin: number;
  radiusMax: number;
  altMin: number;
  altMax: number;
  scaleMin: number;
  scaleMax: number;
  opacityMin: number;
  opacityMax: number;
  /** Radians per second around the island. */
  drift: number;
  /** Bias placement toward the open sea (+Z). */
  seaBias: number;
}

const LAYERS: LayerSpec[] = [
  {
    name: 'horizon',
    count: 17,
    radiusMin: 2300,
    radiusMax: 3250,
    altMin: 210,
    altMax: 400,
    scaleMin: 430,
    scaleMax: 720,
    opacityMin: 0.68,
    opacityMax: 0.9,
    drift: 0.00135,
    seaBias: 0.55,
  },
  {
    name: 'cumulus',
    count: 15,
    radiusMin: 1200,
    radiusMax: 2250,
    altMin: 330,
    altMax: 620,
    scaleMin: 250,
    scaleMax: 470,
    opacityMin: 0.55,
    opacityMax: 0.82,
    drift: 0.0022,
    seaBias: 0.68,
  },
  {
    name: 'high',
    count: 11,
    radiusMin: 820,
    radiusMax: 1900,
    altMin: 620,
    altMax: 900,
    scaleMin: 150,
    scaleMax: 330,
    opacityMin: 0.3,
    opacityMax: 0.56,
    drift: 0.0033,
    seaBias: 0.42,
  },
];

const CLOUD_W = 512;
const CLOUD_H = 256;

/* -------------------------------------------------------------------------- */
/* texture painting                                                           */
/* -------------------------------------------------------------------------- */

interface Puff {
  x: number;
  y: number;
  rx: number;
  ry: number;
  w: number;
}

/**
 * A cumulus painted from overlapping soft lobes: bright cream towers, a warm amber
 * underside and a flat-ish base, eroded by fbm so the silhouette never reads as a
 * stack of circles.
 */
function paintCumulus(seed: number, variant: CloudVariant): HTMLCanvasElement {
  const W = CLOUD_W;
  const H = CLOUD_H;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const c2d = canvas.getContext('2d');
  if (!c2d) return canvas;

  const rng = mulberry32(seed);
  const noise = new Noise(seed);
  const puffs: Puff[] = [];

  const wispy = variant === 'wisp';
  const soft = variant === 'soft';
  const baseY = H * (wispy ? 0.7 : 0.82);
  const spread = wispy ? 0.86 : soft ? 0.62 : 0.78;
  const lobes = wispy ? 9 : soft ? 6 : 8;

  // Main body: a chain of lobes sitting on the base line
  for (let i = 0; i < lobes; i++) {
    const t = i / (lobes - 1);
    const hump = Math.sin(t * Math.PI);
    const cx = W * (0.5 + (t - 0.5) * spread) + (rng() - 0.5) * W * 0.07;
    const cy = baseY - H * (0.04 + rng() * 0.09 + hump * 0.11);
    const r = (0.055 + rng() * 0.05) * W * (soft ? 1.25 : 1);
    puffs.push({
      x: cx,
      y: cy,
      rx: r * (1.05 + rng() * 0.5),
      ry: r * (0.66 + rng() * 0.36),
      w: 0.85 + rng() * 0.5,
    });
  }

  // Towers: taller lumps that catch the last light and give the cloud a cauliflower crown
  const towers = wispy ? 3 : 6;
  for (let i = 0; i < towers; i++) {
    const cx = W * (0.26 + rng() * 0.48);
    const cy = baseY - H * (0.08 + rng() * 0.17);
    const r = (0.05 + rng() * 0.06) * W * (soft ? 1.2 : 1);
    puffs.push({
      x: cx,
      y: cy,
      rx: r * (0.9 + rng() * 0.35),
      ry: r * (0.9 + rng() * 0.45),
      w: 0.66 + rng() * 0.42,
    });
  }

  // A drifting skirt of small puffs softens the base
  for (let i = 0; i < 5; i++) {
    const cx = W * (0.22 + rng() * 0.56);
    const cy = baseY - H * (0.01 + rng() * 0.05);
    const r = (0.03 + rng() * 0.035) * W;
    puffs.push({ x: cx, y: cy, rx: r * 1.7, ry: r * 0.7, w: 0.5 + rng() * 0.4 });
  }

  const img = c2d.createImageData(W, H);
  const px = img.data;
  const alphaBoost = wispy ? 0.72 : soft ? 0.9 : 1;

  for (let y = 0; y < H; y++) {
    const ny = y / H;
    for (let x = 0; x < W; x++) {
      // Density from the lobes
      let m = 0;
      for (let p = 0; p < puffs.length; p++) {
        const pf = puffs[p];
        const dx = (x - pf.x) / pf.rx;
        const dy = (y - pf.y) / pf.ry;
        const d2 = dx * dx + dy * dy;
        if (d2 < 6) m += pf.w * Math.exp(-d2 * 1.45);
      }

      // Billow + erosion
      const billow = noise.fbm(x * 0.0125, y * 0.0125, 4) * 0.5;
      const grain = noise.fbm(x * 0.045 + 13.7, y * 0.045 - 4.1, 3) * 0.16;
      m += billow + grain;
      m -= (noise.noise2(x * 0.09 + 30.5, y * 0.09) + 1) * 0.055;

      // Flat base and soft crown
      const baseFade = 1 - smoothstep(baseY - H * 0.015, baseY + H * 0.085, y);
      const crownFade = smoothstep(0, H * 0.045, y);
      m *= baseFade * crownFade;

      const a = smoothstep(wispy ? 0.4 : 0.32, wispy ? 0.82 : 0.74, m);

      // Vertical light: a cool shadow core lit warm from below, then cream, then
      // near-white crowns. Most of a sunlit cumulus is bright — only the underside
      // carries the amber.
      const t = clamp((baseY - y) / (baseY * 0.94), 0, 1);
      const k1 = smoothstep(0.0, 0.2, t);
      const k2 = smoothstep(0.16, 0.48, t);
      const k3 = smoothstep(0.44, 0.88, t);

      let r = lerp(0.6, 0.92, k1);
      let g = lerp(0.55, 0.84, k1);
      let b = lerp(0.55, 0.76, k1);
      r = lerp(r, 1.0, k2);
      g = lerp(g, 0.952, k2);
      b = lerp(b, 0.872, k2);
      r = lerp(r, 1.0, k3);
      g = lerp(g, 0.994, k3);
      b = lerp(b, 0.966, k3);

      // Sunlit rim on the seaward flank
      const rim = smoothstep(0.45, 0.99, x / W) * (1 - ny * 0.5);
      r += rim * 0.05;
      g += rim * 0.03;
      b += rim * 0.01;

      // Interior shading so big masses are not flat
      const shade =
        0.955 +
        noise.noise2(x * 0.021 + 5.3, y * 0.021 - 8.2) * 0.09 -
        (1 - t) * 0.06 * smoothstep(0.4, 1.3, m);
      r *= shade;
      g *= shade;
      b *= shade;

      // Keep the sprite edges off the texture border
      const border =
        smoothstep(0, 22, x) *
        smoothstep(0, 22, W - 1 - x) *
        smoothstep(0, 14, y) *
        smoothstep(0, 18, H - 1 - y);

      const alpha = a * border * alphaBoost * 255;
      const i = (y * W + x) * 4;
      px[i] = clamp(r, 0, 1) * 255;
      px[i + 1] = clamp(g, 0, 1) * 255;
      px[i + 2] = clamp(b, 0, 1) * 255;
      px[i + 3] = alpha;
    }
  }

  c2d.putImageData(img, 0, 0);
  return canvas;
}

/** A long, very soft warm band for the horizon. */
function paintHaze(seed: number): HTMLCanvasElement {
  const W = 1024;
  const H = 128;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const c2d = canvas.getContext('2d');
  if (!c2d) return canvas;
  const noise = new Noise(seed);
  const img = c2d.createImageData(W, H);
  const px = img.data;

  for (let y = 0; y < H; y++) {
    const v = y / (H - 1);
    const band = Math.pow(Math.sin(v * Math.PI), 1.6);
    for (let x = 0; x < W; x++) {
      const n =
        noise.fbm(x * 0.006, v * 3.1, 3) * 0.5 +
        noise.fbm(x * 0.028 + 7, v * 9.0, 2) * 0.2;
      const a = clamp(band * (0.62 + n), 0, 1);
      const warm = clamp(0.42 + v * 0.3 + n * 0.2, 0, 1);
      const i = (y * W + x) * 4;
      px[i] = lerp(0.97, 1.0, warm) * 255;
      px[i + 1] = lerp(0.82, 0.94, warm) * 255;
      px[i + 2] = lerp(0.68, 0.86, warm) * 255;
      px[i + 3] = a * 255;
    }
  }
  c2d.putImageData(img, 0, 0);
  return canvas;
}

function toTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/* -------------------------------------------------------------------------- */
/* build                                                                      */
/* -------------------------------------------------------------------------- */

export function buildClouds(ctx: WorldContext): WorldModule {
  const group = new THREE.Group();
  group.name = 'clouds';

  const heightScale = ctx.quality.name === 'high' ? 1 : ctx.quality.name === 'medium' ? 0.66 : 0.45;
  const rng = ctx.rng;

  const textures: THREE.CanvasTexture[] = [
    toTexture(paintCumulus(0x51a1f3 + 11, 'big')),
    toTexture(paintCumulus(0x77c39b + 29, 'soft')),
    toTexture(paintCumulus(0x2b91e7 + 47, 'wisp')),
  ];

  const layers: Array<{ group: THREE.Group; drift: number }> = [];

  const place = (spec: LayerSpec): THREE.Group => {
    const g = new THREE.Group();
    g.name = `clouds-${spec.name}`;
    const count = Math.max(3, Math.round(spec.count * heightScale));

    for (let i = 0; i < count; i++) {
      const seaward = rng() < spec.seaBias;
      // +Z is the open bay; bias most clouds over the water
      const angle = seaward
        ? (rng() - 0.5) * 2.35
        : rng() * Math.PI * 2;
      const radius = lerp(spec.radiusMin, spec.radiusMax, Math.sqrt(rng()));

      const variantIndex =
        spec.name === 'high' ? 2 : spec.name === 'horizon' ? (rng() < 0.55 ? 0 : 1) : rng() < 0.5 ? 1 : 0;
      const map = textures[variantIndex];

      const opacity = lerp(spec.opacityMin, spec.opacityMax, rng());
      const tint = new THREE.Color().setHSL(
        0.085 + (rng() - 0.5) * 0.02,
        0.16 + rng() * 0.12,
        0.97 + rng() * 0.03,
      );

      const material = new THREE.SpriteMaterial({
        map,
        color: tint,
        transparent: true,
        opacity,
        depthWrite: false,
        depthTest: true,
        fog: false,
      });

      const sprite = new THREE.Sprite(material);
      const width = lerp(spec.scaleMin, spec.scaleMax, rng());
      const height = width * (CLOUD_H / CLOUD_W);
      sprite.scale.set(width, height, 1);
      sprite.position.set(
        Math.sin(angle) * radius,
        lerp(spec.altMin, spec.altMax, rng()),
        Math.cos(angle) * radius,
      );
      sprite.renderOrder = 4;
      g.add(sprite);
    }

    group.add(g);
    return g;
  };

  for (const spec of LAYERS) {
    layers.push({ group: place(spec), drift: spec.drift });
  }

  // ---------------------------------------------------------------- haze band
  const hazeTexture = toTexture(paintHaze(0x9f31c7));
  const haze = new THREE.Group();
  haze.name = 'clouds-haze';
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2 + 0.13;
    const material = new THREE.SpriteMaterial({
      map: hazeTexture,
      color: new THREE.Color(0xffe9cf),
      transparent: true,
      opacity: 0.2 + (i % 3) * 0.035,
      depthWrite: false,
      depthTest: true,
      fog: false,
    });
    const sprite = new THREE.Sprite(material);
    sprite.scale.set(5400, 620, 1);
    sprite.position.set(
      Math.sin(angle) * 3350,
      96 + (i % 4) * 22,
      Math.cos(angle) * 3350,
    );
    sprite.renderOrder = 2;
    haze.add(sprite);
  }
  group.add(haze);

  const update = (_dt: number, elapsed: number): void => {
    for (let i = 0; i < layers.length; i++) {
      // Rotating the whole bank keeps clouds arriving with no allocation and no seam
      layers[i].group.rotation.y = elapsed * layers[i].drift;
    }
  };

  const dispose = (): void => {
    for (const tex of textures) tex.dispose();
    hazeTexture.dispose();
    group.traverse((obj) => {
      const sprite = obj as THREE.Sprite;
      if (sprite.isSprite) sprite.material.dispose();
    });
  };

  return { group, update, dispose };
}
