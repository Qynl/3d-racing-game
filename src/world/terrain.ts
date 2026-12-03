/**
 * The ground: one mesh, coloured by the heightfield's biome painting, with small
 * procedural grain/normal maps so the sand reads at arm's length instead of looking
 * like a painted surface.
 */
import * as THREE from 'three';
import { Noise } from '../engine/noise';
import type { WorldContext, WorldModule } from './types';

export function buildTerrain(ctx: WorldContext): WorldModule {
  const { heightfield: hf, quality } = ctx;
  const seg = quality.terrainSegments;
  const size = hf.size;

  const geometry = new THREE.PlaneGeometry(size, size, seg, seg);
  geometry.rotateX(-Math.PI / 2);

  const pos = geometry.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const color = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, hf.heightAt(x, z));
    hf.colorAt(x, z, color);
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }

  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();

  const maps = makeDetailMaps();
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
    metalness: 0,
    normalMap: maps.normal,
    normalScale: new THREE.Vector2(0.4, 0.4),
    roughnessMap: maps.roughness,
    map: maps.albedo,
    envMapIntensity: 0.85,
  });
  material.map!.repeat.set(320, 320);
  material.normalMap!.repeat.set(190, 190);
  material.roughnessMap!.repeat.set(140, 140);

  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.frustumCulled = false;
  mesh.name = 'terrain';

  const group = new THREE.Group();
  group.name = 'terrain';
  group.add(mesh);

  return {
    group,
    dispose() {
      geometry.dispose();
      material.dispose();
      maps.albedo.dispose();
      maps.normal.dispose();
      maps.roughness.dispose();
    },
  };
}

/** Small tileable-looking grain maps: albedo speckle, roughness variation, normal. */
function makeDetailMaps() {
  const S = 256;
  const n = new Noise(9137);
  const height = new Float32Array(S * S);

  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const fx = x / S;
      const fy = y / S;
      // wrap by sampling a circle so the tile edges roughly agree
      const a = fx * Math.PI * 2;
      const b = fy * Math.PI * 2;
      height[y * S + x] =
        0.6 * n.fbm(Math.cos(a) * 2.4 + 8, Math.sin(a) * 2.4 + Math.cos(b) * 2.4, 4) +
        0.4 * n.fbm(Math.sin(b) * 5.1 + 2, Math.cos(a) * 5.1 - 7, 3);
    }
  }

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = albedoCanvas.height = S;
  const actx = albedoCanvas.getContext('2d')!;
  const albedo = actx.createImageData(S, S);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = roughCanvas.height = S;
  const rctx = roughCanvas.getContext('2d')!;
  const rough = rctx.createImageData(S, S);

  for (let i = 0; i < S * S; i++) {
    const h = height[i];
    const grain = 0.93 + h * 0.07;
    const v = Math.max(0, Math.min(255, grain * 255)) | 0;
    albedo.data[i * 4] = v;
    albedo.data[i * 4 + 1] = v;
    albedo.data[i * 4 + 2] = v;
    albedo.data[i * 4 + 3] = 255;

    const r = Math.max(0, Math.min(255, (226 + h * 24) | 0));
    rough.data[i * 4] = r;
    rough.data[i * 4 + 1] = r;
    rough.data[i * 4 + 2] = r;
    rough.data[i * 4 + 3] = 255;
  }
  actx.putImageData(albedo, 0, 0);
  rctx.putImageData(rough, 0, 0);

  const normalCanvas = document.createElement('canvas');
  normalCanvas.width = normalCanvas.height = S;
  const nctx = normalCanvas.getContext('2d')!;
  const normal = nctx.createImageData(S, S);
  const strength = 1.9;

  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const xl = height[y * S + ((x - 1 + S) % S)];
      const xr = height[y * S + ((x + 1) % S)];
      const yu = height[((y - 1 + S) % S) * S + x];
      const yd = height[((y + 1) % S) * S + x];
      const nx = (xl - xr) * strength;
      const ny = (yu - yd) * strength;
      const len = Math.hypot(nx, ny, 1);
      const i = (y * S + x) * 4;
      normal.data[i] = ((nx / len) * 0.5 + 0.5) * 255;
      normal.data[i + 1] = ((ny / len) * 0.5 + 0.5) * 255;
      normal.data[i + 2] = (1 / len) * 0.5 * 255 + 127;
      normal.data[i + 3] = 255;
    }
  }
  nctx.putImageData(normal, 0, 0);

  const albedoTexture = new THREE.CanvasTexture(albedoCanvas);
  albedoTexture.wrapS = albedoTexture.wrapT = THREE.RepeatWrapping;
  albedoTexture.colorSpace = THREE.SRGBColorSpace;
  albedoTexture.anisotropy = 8;

  const normalTexture = new THREE.CanvasTexture(normalCanvas);
  normalTexture.wrapS = normalTexture.wrapT = THREE.RepeatWrapping;
  normalTexture.colorSpace = THREE.NoColorSpace;
  normalTexture.anisotropy = 8;

  const roughnessTexture = new THREE.CanvasTexture(roughCanvas);
  roughnessTexture.wrapS = roughnessTexture.wrapT = THREE.RepeatWrapping;
  roughnessTexture.colorSpace = THREE.NoColorSpace;

  return { albedo: albedoTexture, normal: normalTexture, roughness: roughnessTexture };
}
